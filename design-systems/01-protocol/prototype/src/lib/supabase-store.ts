import { createHash, randomUUID } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { beijingDateString, beijingDateNDaysAgo, SITE_TZ_OFFSET_HOURS } from './date.ts';
import { PRICING_SNAPSHOT_DATE, normalizeModelId, priceUsage } from './token-pricing.mjs';
import {
  aggregateCanonicalTurns,
  aggregateRankEvents,
  dedupSignaturesOverlap,
  expandDailyHistoryEvents,
  normalizeDeviceUpload,
  normalizeToolTokens,
  rankMetricsFromTokens,
  reconcileDeviceTurns,
  sortRankRows,
  validateTurnRecord,
} from './tokenrank-domain.mjs';
import type { RankMetric, TimeseriesEvent, TokenUpdateOptions, TokenUpdateResult, UserRankData } from './kv.ts';
import type { CodexAccountAudit, CodexLedgerPayload } from './codex-ledger.ts';
import {
  DEVICE_UPLOAD_DAILY_LIMIT,
  DEVICE_UPLOAD_IN_FLIGHT_SECONDS,
  type DeviceUploadLease,
  type DeviceUploadSkip,
} from './upload-cadence.ts';

export interface SupabaseConfig {
  url: string;
  serviceKey: string;
  fetcher?: typeof fetch;
}

const PAGE_SIZE = 1000;
const UPSERT_BATCH = 500;
const MAX_PARTS = 64;
const MAX_PART_BYTES = 16 * 1024 * 1024;
const MAX_BATCH_BYTES = 192 * 1024 * 1024;
const PARTS_TTL_MS = 1800 * 1000;
const AUDIT_TIMEOUT_MS = 1500;
const VALID_BATCH_ID = /^[a-f0-9]{32}$/;

function cleanEnv(raw: string | undefined): string {
  return (raw || '').trim().replace(/(?:\\r|\\n)+$/g, '').trim();
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const url = cleanEnv(process.env.SUPABASE_URL).replace(/\/+$/, '');
  const serviceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !serviceKey) return null;
  return { url, serviceKey };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

function deviceHashOf(deviceId: string): string {
  return createHash('sha256').update(deviceId).digest('hex');
}

function dailyWindow(now: number) {
  const day = beijingDateString(new Date(now));
  const start = Date.parse(`${day}T00:00:00Z`) - SITE_TZ_OFFSET_HOURS * 3_600_000;
  return { day, start, ttl: Math.max(1, Math.ceil((start + 86_400_000 - now) / 1000)) };
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

function inList(values: string[]): string {
  return `(${values.map((v) => `"${enc(v.replace(/\\/g, '\\\\').replace(/"/g, '\\"'))}"`).join(',')})`;
}

// ---------------------------------------------------------------------------
// Thin PostgREST client (zero npm dependencies, native fetch over HTTPS)
// ---------------------------------------------------------------------------
export class SupabaseRestClient {
  readonly url: string;
  readonly serviceKey: string;
  readonly fetcher: typeof fetch;

  constructor(config: SupabaseConfig) {
    this.url = config.url.replace(/\/+$/, '');
    this.serviceKey = config.serviceKey;
    this.fetcher = config.fetcher || globalThis.fetch;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    // New Supabase `sb_secret_...` keys are non-JWT keys authenticated strictly
    // via `apikey` (sending them as `Authorization: Bearer` triggers a JWT
    // parse failure). Legacy `service_role` JWTs (3 dot-separated segments)
    // require both `apikey` and `Authorization: Bearer`.
    const isLegacyJwt = !this.serviceKey.startsWith('sb_') && this.serviceKey.split('.').length === 3;
    return {
      apikey: this.serviceKey,
      ...(isLegacyJwt ? { Authorization: `Bearer ${this.serviceKey}` } : {}),
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  async request(path: string, init: RequestInit = {}, extraHeaders: Record<string, string> = {}): Promise<Response> {
    const res = await this.fetcher(`${this.url}/rest/v1/${path}`, {
      ...init,
      headers: this.headers(extraHeaders),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Supabase REST ${init.method || 'GET'} ${path} failed (${res.status}): ${text.slice(0, 300)}`);
    }
    return res;
  }

  async select<T = any>(path: string): Promise<T[]> {
    const res = await this.request(path, { method: 'GET' });
    return (await res.json()) as T[];
  }

  async selectAllPages<T = any>(path: string): Promise<T[]> {
    const all: T[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const res = await this.request(path, { method: 'GET' }, {
        Range: `${offset}-${offset + PAGE_SIZE - 1}`,
        'Range-Unit': 'items',
      });
      const batch = (await res.json()) as T[];
      if (!Array.isArray(batch) || batch.length === 0) break;
      all.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }
    return all;
  }

  async upsert(table: string, rows: any[], onConflict: string, ignoreDuplicates = false): Promise<any[]> {
    if (!rows.length) return [];
    const results: any[] = [];
    const prefer = ignoreDuplicates
      ? 'resolution=ignore-duplicates,return=minimal'
      : 'resolution=merge-duplicates,return=minimal';
    for (let i = 0; i < rows.length; i += UPSERT_BATCH) {
      const slice = rows.slice(i, i + UPSERT_BATCH);
      await this.request(
        `${table}?on_conflict=${enc(onConflict)}`,
        { method: 'POST', body: JSON.stringify(slice) },
        { Prefer: prefer },
      );
    }
    return results;
  }

  async patch(path: string, body: Record<string, any>): Promise<void> {
    await this.request(path, { method: 'PATCH', body: JSON.stringify(body) }, { Prefer: 'return=minimal' });
  }

  async del(path: string): Promise<void> {
    await this.request(path, { method: 'DELETE' }, { Prefer: 'return=minimal' });
  }

  async rpc<T = any>(fnName: string, args: Record<string, any>): Promise<T> {
    const res = await this.request(`rpc/${fnName}`, {
      method: 'POST',
      body: JSON.stringify(args),
    });
    const text = await res.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }
}

let cachedClient: SupabaseRestClient | null = null;
let cachedKey = '';

export function getSupabaseClient(override?: SupabaseConfig): SupabaseRestClient | null {
  if (override) return new SupabaseRestClient(override);
  const cfg = getSupabaseConfig();
  if (!cfg) return null;
  const key = `${cfg.url}|${cfg.serviceKey}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new SupabaseRestClient(cfg);
    cachedKey = key;
  }
  return cachedClient;
}

// ---------------------------------------------------------------------------
// Users, tokens & info
// ---------------------------------------------------------------------------
export async function sbGetOrCreateUploadToken(client: SupabaseRestClient, userId: string): Promise<string> {
  const existing = await client.select<{ upload_token: string | null }>(
    `tr_users?user_id=eq.${enc(userId)}&select=upload_token&limit=1`,
  );
  if (existing[0]?.upload_token) return existing[0].upload_token;

  const candidate = randomUUID();
  await client.upsert('tr_users', [{ user_id: userId, upload_token: candidate }], 'user_id', true);
  await client.patch(
    `tr_users?user_id=eq.${enc(userId)}&upload_token=is.null`,
    { upload_token: candidate, updated_at: new Date().toISOString() },
  );
  const reread = await client.select<{ upload_token: string | null }>(
    `tr_users?user_id=eq.${enc(userId)}&select=upload_token&limit=1`,
  );
  return reread[0]?.upload_token || candidate;
}

export async function sbSaveUserInfo(
  client: SupabaseRestClient,
  userId: string,
  info: { name: string; login?: string; image?: string },
): Promise<void> {
  const nowIso = new Date().toISOString();
  await client.upsert('tr_users', [{
    user_id: userId,
    name: info.name || 'Anonymous',
    login: info.login || '',
    image: info.image || '/icon-512x512.png',
    created_at: nowIso,
    updated_at: nowIso,
  }], 'user_id', true);
  await client.patch(`tr_users?user_id=eq.${enc(userId)}`, {
    name: info.name || 'Anonymous',
    login: info.login || '',
    image: info.image || '/icon-512x512.png',
    updated_at: nowIso,
  });
}

export async function sbGetUserIdByToken(client: SupabaseRestClient, token: string): Promise<string | null> {
  if (!token) return null;
  const rows = await client.select<{ user_id: string }>(
    `tr_users?upload_token=eq.${enc(token)}&select=user_id&limit=1`,
  );
  return rows[0]?.user_id ?? null;
}

export async function sbGetUserInfo(
  client: SupabaseRestClient,
  userId: string,
): Promise<{ name: string; login: string; image: string } | null> {
  const rows = await client.select<{ name: string; login: string; image: string }>(
    `tr_users?user_id=eq.${enc(userId)}&select=name,login,image&limit=1`,
  );
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Upload cadence (atomic Postgres RPCs)
// ---------------------------------------------------------------------------
export async function sbClaimDeviceUploadWindow(
  client: SupabaseRestClient,
  userId: string,
  deviceId: string,
  now = Date.now(),
): Promise<DeviceUploadLease | DeviceUploadSkip> {
  const window = dailyWindow(now);
  const owner = randomUUID();
  const res = await client.rpc<{ claimed: boolean; reason: 'upload_in_flight' | 'daily_upload_limit' | null; retry_after_seconds: number }>(
    'tr_claim_upload_window',
    {
      p_user_id: userId,
      p_device_hash: deviceHashOf(deviceId),
      p_day: window.day,
      p_owner: owner,
      p_in_flight_sec: DEVICE_UPLOAD_IN_FLIGHT_SECONDS,
      p_daily_limit: DEVICE_UPLOAD_DAILY_LIMIT,
      p_day_ttl_sec: window.ttl,
    },
  );
  if (res?.claimed) return { owner };
  return {
    reason: res?.reason === 'upload_in_flight' ? 'upload_in_flight' : 'daily_upload_limit',
    retryAfterSeconds: Math.max(1, Number(res?.retry_after_seconds) || window.ttl),
  };
}

export async function sbCompleteDeviceUploadWindow(
  client: SupabaseRestClient,
  userId: string,
  deviceId: string,
  lease: DeviceUploadLease,
  now = Date.now(),
  receipt?: { batchId: string; value: Record<string, any> | string },
): Promise<void> {
  const window = dailyWindow(now);
  const receiptJson = receipt
    ? (typeof receipt.value === 'string' ? JSON.parse(receipt.value) : receipt.value)
    : null;
  const ok = await client.rpc<boolean>('tr_complete_upload_window', {
    p_user_id: userId,
    p_device_hash: deviceHashOf(deviceId),
    p_day: window.day,
    p_owner: lease.owner,
    p_batch_id: receipt?.batchId ?? null,
    p_receipt: receiptJson,
  });
  if (receipt && ok !== true) {
    throw new Error('Upload completion lease was lost');
  }
}

export async function sbReleaseDeviceUploadWindow(
  client: SupabaseRestClient,
  userId: string,
  deviceId: string,
  lease: DeviceUploadLease,
): Promise<void> {
  await client.rpc('tr_release_upload_window', {
    p_user_id: userId,
    p_device_hash: deviceHashOf(deviceId),
    p_owner: lease.owner,
  });
}

// ---------------------------------------------------------------------------
// Chunked upload parts & receipts
// ---------------------------------------------------------------------------
function invalidParts(): never {
  throw new Error('Invalid Codex ledger upload batch; restart the upload');
}

export async function sbStageUploadPart(
  client: SupabaseRestClient,
  userId: string,
  deviceId: string,
  part: any,
): Promise<void> {
  if (!part || typeof part.id !== 'string' || !VALID_BATCH_ID.test(part.id)
    || !Number.isInteger(part.count) || part.count < 1 || part.count > MAX_PARTS
    || !Number.isInteger(part.index) || part.index < 0 || part.index >= part.count
    || !Array.isArray(part.records) || part.records.length < 1 || part.records.length > 10000) {
    invalidParts();
  }
  const records = part.records.map(validateTurnRecord);
  if (records.some((r: any) => !r)) invalidParts();
  const json = JSON.stringify(records);
  const bytes = Buffer.byteLength(json);
  if (bytes > MAX_PART_BYTES) invalidParts();
  const compressed = gzipSync(json, { level: 1 });
  if (compressed.length > 2 * 1024 * 1024) invalidParts();

  const dh = deviceHashOf(deviceId);
  const existing = await client.select<{ batch_id: string; part_index: number; part_count: number; bytes: number; record_count: number; owner: string | null }>(
    `tr_upload_parts?user_id=eq.${enc(userId)}&device_hash=eq.${enc(dh)}&select=batch_id,part_index,part_count,bytes,record_count,owner`,
  );
  if (existing.some((r) => r.owner !== null)) invalidParts();
  const otherBatch = existing.find((r) => r.batch_id !== part.id);
  if (otherBatch) {
    if (part.index !== 0) invalidParts();
    await client.del(`tr_upload_parts?user_id=eq.${enc(userId)}&device_hash=eq.${enc(dh)}`);
  } else {
    const sameBatch = existing.filter((r) => r.batch_id === part.id);
    if (sameBatch.length === 0 && part.index !== 0) invalidParts();
    if (sameBatch.length > 0 && sameBatch[0].part_count !== part.count) invalidParts();
    const totalBytes = sameBatch.filter((r) => r.part_index !== part.index).reduce((s, r) => s + r.bytes, 0) + bytes;
    const totalRecords = sameBatch.filter((r) => r.part_index !== part.index).reduce((s, r) => s + r.record_count, 0) + records.length;
    if (totalBytes > MAX_BATCH_BYTES || totalRecords > 200_000) invalidParts();
  }

  await client.upsert('tr_upload_parts', [{
    user_id: userId,
    device_hash: dh,
    batch_id: part.id,
    part_index: part.index,
    part_count: part.count,
    payload_b64: compressed.toString('base64'),
    bytes,
    record_count: records.length,
    owner: null,
    expires_at: new Date(Date.now() + PARTS_TTL_MS).toISOString(),
  }], 'user_id,device_hash,batch_id,part_index');
}

export async function sbReadUploadParts(
  client: SupabaseRestClient,
  userId: string,
  deviceId: string,
  batchId: string,
  owner: string,
): Promise<any[]> {
  if (!VALID_BATCH_ID.test(batchId)) invalidParts();
  const dh = deviceHashOf(deviceId);
  const rows = await client.select<{ part_index: number; part_count: number; payload_b64: string; owner: string | null }>(
    `tr_upload_parts?user_id=eq.${enc(userId)}&device_hash=eq.${enc(dh)}&batch_id=eq.${enc(batchId)}&order=part_index.asc`,
  );
  if (!rows.length) invalidParts();
  const expectedCount = rows[0].part_count;
  if (rows.length !== expectedCount || rows.some((r) => r.owner && r.owner !== owner)) invalidParts();

  await client.patch(
    `tr_upload_parts?user_id=eq.${enc(userId)}&device_hash=eq.${enc(dh)}&batch_id=eq.${enc(batchId)}`,
    { owner, expires_at: new Date(Date.now() + PARTS_TTL_MS).toISOString() },
  );

  const records: any[] = [];
  for (let i = 0; i < expectedCount; i++) {
    if (rows[i].part_index !== i) invalidParts();
    const decoded = JSON.parse(gunzipSync(Buffer.from(rows[i].payload_b64, 'base64'), { maxOutputLength: MAX_PART_BYTES }).toString('utf8'));
    if (!Array.isArray(decoded) || decoded.length > 10000) invalidParts();
    for (const r of decoded) records.push(r);
  }
  return records;
}

export async function sbReadUploadReceipt(
  client: SupabaseRestClient,
  userId: string,
  deviceId: string,
  batchId: string,
): Promise<any | null> {
  if (!VALID_BATCH_ID.test(batchId)) invalidParts();
  const dh = deviceHashOf(deviceId);
  const rows = await client.select<{ receipt: any }>(
    `tr_upload_receipts?user_id=eq.${enc(userId)}&device_hash=eq.${enc(dh)}&batch_id=eq.${enc(batchId)}&expires_at=gt.${enc(new Date().toISOString())}&limit=1`,
  );
  return rows[0]?.receipt ?? null;
}

export async function sbReleaseUploadParts(
  client: SupabaseRestClient,
  userId: string,
  deviceId: string,
  batchId: string,
  owner: string,
): Promise<void> {
  const dh = deviceHashOf(deviceId);
  await client.patch(
    `tr_upload_parts?user_id=eq.${enc(userId)}&device_hash=eq.${enc(dh)}&batch_id=eq.${enc(batchId)}&owner=eq.${enc(owner)}`,
    { owner: null },
  );
}

// ---------------------------------------------------------------------------
// Account audit snapshot
// ---------------------------------------------------------------------------
export async function sbStoreAccountAuditWithTimeout(
  client: SupabaseRestClient,
  userId: string,
  audit: unknown,
): Promise<CodexAccountAudit | null> {
  if (!audit || typeof audit !== 'object' || Array.isArray(audit)) return null;
  const value = audit as Record<string, any>;
  if (typeof value.account_audit_key !== 'string' || !/^[a-f0-9]{64}$/i.test(value.account_audit_key)) return null;
  if (!Number.isSafeInteger(value.lifetime_tokens) || value.lifetime_tokens < 0) return null;
  if (!Array.isArray(value.daily_buckets) || value.daily_buckets.length > 3660) return null;
  const observed = new Date(String(value.observed_at || ''));
  if (Number.isNaN(observed.getTime())) return null;

  const sanitized: CodexAccountAudit = {
    account_audit_key: value.account_audit_key.toLowerCase(),
    lifetime_tokens: value.lifetime_tokens,
    daily_buckets: value.daily_buckets
      .filter((b: any) => b && typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isSafeInteger(b.tokens) && b.tokens >= 0)
      .map((b: any) => ({ date: b.date, tokens: b.tokens })),
    observed_at: observed.toISOString(),
  };

  try {
    await Promise.race([
      client.upsert('tr_codex_audits', [{
        user_id: userId,
        account_audit_key: sanitized.account_audit_key,
        lifetime_tokens: sanitized.lifetime_tokens,
        daily_buckets: sanitized.daily_buckets,
        observed_at: sanitized.observed_at,
        updated_at: new Date().toISOString(),
      }], 'user_id,account_audit_key'),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('audit timeout')), AUDIT_TIMEOUT_MS)),
    ]);
    return sanitized;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Codex turns row <-> canonical envelope conversion
// ---------------------------------------------------------------------------
function turnRowToEnvelope(row: any): Record<string, any> {
  const record: Record<string, any> = {
    turn_key: row.turn_key,
    session_key: row.session_key,
    model: row.model || 'unknown',
    input_total: Number(row.input_total) || 0,
    net_new_input: Number(row.net_new_input) || 0,
    output: Number(row.output_tokens) || 0,
    cache_read: Number(row.cache_read) || 0,
    cache_write: Number(row.cache_write) || 0,
    total: Number(row.total_tokens) || 0,
    norm: Number(row.norm_tokens) || 0,
    pricing_tiers: row.pricing_tiers || {},
    daily: row.daily || {},
    ...(row.source_kind === 'sqlite_fallback' ? { source_kind: 'sqlite_fallback' } : {}),
  };
  const deviceVersions = row.device_versions && typeof row.device_versions === 'object' && Object.keys(row.device_versions).length > 0
    ? row.device_versions
    : { restored: record };
  return {
    record,
    device_versions: deviceVersions,
    source_devices: Object.keys(deviceVersions).sort(),
  };
}

export function envelopeToTurnRow(userId: string, env: any, nowIso: string): Record<string, any> {
  const r = env.record;
  return {
    user_id: userId,
    turn_key: r.turn_key,
    session_key: r.session_key,
    model: r.model || 'unknown',
    source_kind: r.source_kind === 'sqlite_fallback' ? 'sqlite_fallback' : 'jsonl',
    input_total: Math.floor(Number(r.input_total) || 0),
    net_new_input: Math.floor(Number(r.net_new_input) || 0),
    output_tokens: Math.floor(Number(r.output) || 0),
    cache_read: Math.floor(Number(r.cache_read) || 0),
    cache_write: Math.floor(Number(r.cache_write) || 0),
    total_tokens: Math.floor(Number(r.total) || 0),
    norm_tokens: Math.floor(Number(r.norm) || 0),
    pricing_tiers: r.pricing_tiers || {},
    daily: r.daily || {},
    device_versions: env.device_versions || {},
    updated_at: nowIso,
  };
}

export function buildCodexDailyEventRows(canonical: Record<string, any>): any[] {
  const days: Record<string, Record<string, any>> = Object.create(null);
  for (const envelope of Object.values(canonical)) {
    const record = validateTurnRecord(envelope?.record) as Record<string, any> | null;
    if (!record) continue;
    const model = normalizeModelId(record.model);
    for (const [date, usage] of Object.entries(record.daily as Record<string, Record<string, any>>)) {
      days[date] ||= Object.create(null);
      if (!days[date][model.id]) {
        days[date][model.id] = {
          input_total: 0, net_new_input: 0, output: 0, cache_read: 0, cache_write: 0,
          total: 0, norm: 0, cost: 0, estimated: false,
        };
      }
      const target = days[date][model.id];
      const price = priceUsage(record.model, usage.pricing_tiers);
      target.input_total += Number(usage.input_total) || 0;
      target.net_new_input += Number(usage.net_new_input) || 0;
      target.output += Number(usage.output) || 0;
      target.cache_read += Number(usage.cache_read) || 0;
      target.cache_write += Number(usage.cache_write) || 0;
      target.total += Number(usage.total) || 0;
      target.norm += Number(usage.norm) || 0;
      target.cost += Number(price.usd) || 0;
      target.estimated ||= Boolean(price.estimated);
    }
  }
  const rows: any[] = [];
  for (const [day, models] of Object.entries(days)) {
    const ts = new Date(`${day}T00:00:00.000Z`).getTime();
    for (const [model, usage] of Object.entries(models)) {
      if (usage.total <= 0) continue;
      rows.push({
        day,
        device_id: 'codex-ledger-v5',
        tool: 'codex',
        model,
        source: 'codex-ledger-v5',
        event_ts: ts,
        tokens: Math.floor(usage.total),
        raw_tokens: Math.floor(usage.total),
        norm_tokens: Math.floor(usage.norm),
        in_tokens: Math.floor(usage.net_new_input),
        out_tokens: Math.floor(usage.output),
        cache_read_tokens: Math.floor(usage.cache_read),
        cache_write_tokens: Math.floor(usage.cache_write),
        cost_usd: Number(usage.cost) || 0,
        pricing_estimated: Boolean(usage.estimated),
        pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
        day_signature: null,
      });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Main ingestion path: updateTokenUsage backed by Supabase Postgres
// ---------------------------------------------------------------------------
export async function sbUpdateTokenUsage(
  client: SupabaseRestClient,
  userId: string,
  name: string,
  image: string,
  tokens: Record<string, any>,
  deviceId = 'default_device',
  options: TokenUpdateOptions = {},
): Promise<TokenUpdateResult> {
  const nowIso = new Date().toISOString();
  const historyData = options.historyData ?? null;
  const historyCompleteTools = options.historyCompleteTools ?? [];
  const codexLedger: CodexLedgerPayload | null = options.codexLedger ?? null;
  const isLegacyCodexTool = (tool: string) => tool === 'codex';

  // Ensure user row exists while preserving original created_at & upload_token
  await client.upsert('tr_users', [{
    user_id: userId,
    name: name || 'Anonymous Developer',
    image: image || '/icon-512x512.png',
    created_at: nowIso,
    updated_at: nowIso,
  }], 'user_id', true);

  // Load all devices for this user
  const existingDeviceRows = await client.select<{
    device_id: string; tokens: Record<string, any>; watermarks: Record<string, any>; codex_ledger_version: number;
  }>(`tr_devices?user_id=eq.${enc(userId)}&select=device_id,tokens,watermarks,codex_ledger_version`);

  const devicesById = new Map(existingDeviceRows.map((d) => [d.device_id, d]));
  const currentDeviceRow = devicesById.get(deviceId);

  // 1. Canonical Codex v5 ledger sync (row-level, history-preserving)
  let codexSummary: { lifetime: any; daily: any; models: any } | null = null;
  let canonicalTurnCount = 0;

  if (codexLedger) {
    if (codexLedger.version !== 5 || codexLedger.full_sync !== true || !Array.isArray(codexLedger.records)) {
      throw new Error('Invalid Codex ledger upload');
    }
    const validatedIncoming = codexLedger.records.map(validateTurnRecord);
    if (validatedIncoming.some((r) => r === null)) {
      throw new Error('Invalid Codex ledger turn record');
    }
    const expectedManifest = createHash('sha256')
      .update(validatedIncoming.map((r: any) => r.turn_key).sort().join('\n'))
      .digest('hex');
    if (typeof codexLedger.manifest_hash !== 'string' || codexLedger.manifest_hash.toLowerCase() !== expectedManifest) {
      throw new Error('Codex ledger manifest mismatch');
    }

    const existingTurnRows = await client.selectAllPages<any>(
      `tr_codex_turns?user_id=eq.${enc(userId)}`,
    );
    const existingCanonical: Record<string, any> = Object.create(null);
    for (const row of existingTurnRows) {
      existingCanonical[row.turn_key] = turnRowToEnvelope(row);
    }

    const nextCanonical = reconcileDeviceTurns(existingCanonical, deviceId, validatedIncoming) as Record<string, any>;

    // Upsert only new/changed turns
    const rowsToUpsert: any[] = [];
    for (const [turnKey, env] of Object.entries(nextCanonical)) {
      const prev = existingCanonical[turnKey];
      if (!prev || JSON.stringify(prev.record) !== JSON.stringify(env.record)
        || JSON.stringify(prev.source_devices) !== JSON.stringify(env.source_devices)) {
        rowsToUpsert.push(envelopeToTurnRow(userId, env, nowIso));
      }
    }
    if (rowsToUpsert.length) {
      await client.upsert('tr_codex_turns', rowsToUpsert, 'user_id,turn_key');
    }

    // Delete any superseded sqlite_fallback turns that were removed by session-level dedup
    const deletedKeys = Object.keys(existingCanonical).filter((k) => !(k in nextCanonical));
    for (let i = 0; i < deletedKeys.length; i += 100) {
      const batch = deletedKeys.slice(i, i + 100);
      await client.del(`tr_codex_turns?user_id=eq.${enc(userId)}&turn_key=in.${inList(batch)}`);
    }

    codexSummary = aggregateCanonicalTurns(nextCanonical);
    canonicalTurnCount = Object.keys(nextCanonical).length;

    // Atomically replace Codex v5 daily events
    const codexDailyRows = buildCodexDailyEventRows(nextCanonical);
    await client.rpc('tr_replace_codex_daily_events', {
      p_user_id: userId,
      p_events: codexDailyRows,
    });
  } else {
    // Check if user already has a canonical v5 Codex ledger in Postgres
    const anyV5 = existingDeviceRows.some((d) => d.codex_ledger_version === 5);
    if (anyV5) {
      const existingTurnRows = await client.selectAllPages<any>(
        `tr_codex_turns?user_id=eq.${enc(userId)}`,
      );
      if (existingTurnRows.length) {
        const existingCanonical: Record<string, any> = Object.create(null);
        for (const row of existingTurnRows) existingCanonical[row.turn_key] = turnRowToEnvelope(row);
        codexSummary = aggregateCanonicalTurns(existingCanonical);
        canonicalTurnCount = existingTurnRows.length;
      }
    }
  }

  const excludesLegacyCodex = Boolean(codexLedger) || currentDeviceRow?.codex_ledger_version === 5;
  const completeHistoryTools = new Set(
    historyCompleteTools.filter((t) => /^[a-z0-9_+-]+$/i.test(t) && !(excludesLegacyCodex && isLegacyCodexTool(t))),
  );

  // 2. Non-destructive merge of device non-Codex tools
  const incomingTokens: Record<string, any> = normalizeDeviceUpload(tokens, { hasCodexLedger: excludesLegacyCodex });
  const oldDeviceTokens: Record<string, any> = currentDeviceRow?.tokens
    ? normalizeDeviceUpload(currentDeviceRow.tokens, { hasCodexLedger: excludesLegacyCodex })
    : {};

  const normalizedTokens: Record<string, any> = { ...incomingTokens };
  for (const [tool, oldVal] of Object.entries(oldDeviceTokens)) {
    if (tool === 'total' || tool === 'history') continue;
    if (excludesLegacyCodex && isLegacyCodexTool(tool)) continue;
    const incomingVal = normalizedTokens[tool];
    if (!incomingVal || (Number(incomingVal.total) || 0) < (Number(oldVal.total) || 0)) {
      normalizedTokens[tool] = oldVal;
    }
  }

  // Clean legacy codex daily rows for this device if migrated to v5
  if (excludesLegacyCodex) {
    await client.del(
      `tr_daily_events?user_id=eq.${enc(userId)}&device_id=eq.${enc(deviceId)}&tool=eq.codex&source=neq.codex-ledger-v5`,
    );
  }

  const todayStr = beijingDateString();
  const deviceTotal = Object.entries(normalizedTokens)
    .filter(([tool]) => tool !== 'total' && tool !== 'history')
    .reduce((acc, [, val]) => acc + (Number((val as any).total) || 0), 0);

  const modelFor = (tool: string): string => {
    if (tool === 'cursor' || tool === 'codex' || tool === 'codex_proxy') return 'gpt-5.6-sol';
    if (tool === 'antigravity' || tool === 'gemini') return 'gemini-2.5-pro';
    if (tool === 'claude') return 'claude-3-5-sonnet';
    return 'unknown';
  };

  // 3. Upsert per-day history events (identical eligibility predicate to kv.ts)
  if (historyData) {
    let existingLegacyDays: Set<string> | null = null;
    if (completeHistoryTools.size === 0) {
      const legacyRows = await client.selectAllPages<{ day: string }>(
        `tr_daily_events?user_id=eq.${enc(userId)}&device_id=eq.${enc(deviceId)}&select=day`,
      );
      existingLegacyDays = new Set(legacyRows.map((r) => String(r.day).slice(0, 10)));
    }

    const dayTasks: Array<() => Promise<void>> = [];
    for (const [dateStr, toolsObj] of Object.entries(historyData)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      if (completeHistoryTools.size === 0 && (dateStr >= todayStr || existingLegacyDays?.has(dateStr))) continue;
      const isEligibleHistoryTool = (tool: string) => {
        if (tool === 'total' || tool === 'history') return false;
        if (excludesLegacyCodex && isLegacyCodexTool(tool)) return false;
        if (completeHistoryTools.size > 0 && !completeHistoryTools.has(tool) && dateStr >= todayStr) return false;
        return true;
      };
      const incomingTools = Object.keys(toolsObj).filter(isEligibleHistoryTool);
      if (incomingTools.length === 0) continue;

      const dayEvents: any[] = [];
      for (const tool of incomingTools) {
        const expanded = expandDailyHistoryEvents(tool, (toolsObj as Record<string, any>)[tool], modelFor(tool));
        const daySum = expanded.reduce((s, item) => s + (Number(item.total) || 0), 0);
        const isCumulativeDump = completeHistoryTools.size === 0 && deviceTotal > 0 && daySum > 0.5 * deviceTotal;
        if (daySum <= 0 || isCumulativeDump) continue;
        for (const normalized of expanded) {
          const hVal = Number(normalized.total) || 0;
          const rawTokens = Number(normalized.raw_total ?? normalized.total) || 0;
          const normTokens = Number.isFinite(Number(normalized.norm)) ? Number(normalized.norm) : hVal;
          if (hVal <= 0) continue;
          dayEvents.push({
            tool,
            model: normalized.model || modelFor(tool),
            source: completeHistoryTools.size > 0 ? 'agent-history-v2' : 'agent-history-legacy',
            event_ts: new Date(dateStr).getTime(),
            tokens: Math.floor(hVal),
            raw_tokens: Math.floor(rawTokens),
            norm_tokens: Math.floor(normTokens),
            in_tokens: Math.floor(Number(normalized.in) || 0),
            out_tokens: Math.floor(Number(normalized.out) || 0),
            cache_read_tokens: Math.floor(Number(normalized.cache_read) || 0),
            cache_write_tokens: Math.floor(Number(normalized.cache_write) || 0),
            cost_usd: Number(normalized.cost) || 0,
            pricing_estimated: Boolean(normalized.pricing_estimated),
            pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
            day_signature: normalized.day_signature || null,
          });
        }
      }

      dayTasks.push(() => client.rpc('tr_replace_device_day_events', {
        p_user_id: userId,
        p_device_id: deviceId,
        p_day: dateStr,
        p_tools: incomingTools,
        p_events: dayEvents,
      }));
    }

    for (let i = 0; i < dayTasks.length; i += 8) {
      await Promise.all(dayTasks.slice(i, i + 8).map((fn) => fn()));
    }
  }

  // 4. Watermark deltas for history-less tools (cursor, cherry, workbuddy, etc.)
  const watermarks: Record<string, any> = { ...(currentDeviceRow?.watermarks || {}) };
  const todayDeltaRows: any[] = [];
  const DAY_CAP = completeHistoryTools.size > 0 ? Number.POSITIVE_INFINITY : 2_000_000_000;

  for (const [tool, valObj] of Object.entries(incomingTokens)) {
    if (tool === 'total' || tool === 'history') continue;
    if (excludesLegacyCodex && isLegacyCodexTool(tool)) continue;
    if (completeHistoryTools.has(tool)) continue;
    const vobj = valObj as any;
    const oldToolData = watermarks[tool] || oldDeviceTokens[tool];
    const hasBaseline = !!oldToolData;
    const oldHigh = oldToolData ? (Number(oldToolData.total) || 0) : 0;
    const lastSeen = oldToolData
      ? (Number.isFinite(Number(oldToolData.last_seen)) ? Number(oldToolData.last_seen) : oldHigh)
      : 0;
    const lastSeenCounters = oldToolData?.last_seen_counters || oldToolData;
    const valTotal = Number(vobj.total) || 0;
    const deltaAboveHigh = valTotal - oldHigh;
    const isPostResetGrowth = hasBaseline && oldHigh > 0 && lastSeen > 0
      && valTotal > lastSeen && valTotal < oldHigh * 0.8;

    let eventTokens = 0, rawTokens = 0, normTokens = 0;
    let inTokens = 0, outTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0;

    if (hasBaseline && deltaAboveHigh > 0) {
      eventTokens = deltaAboveHigh;
      rawTokens = Math.max(0, (Number(vobj.raw_total) || valTotal) - (Number(oldToolData.raw_total) || oldHigh));
      normTokens = Math.max(0, (Number(vobj.norm) || valTotal) - (Number(oldToolData.norm) || oldHigh));
      inTokens = Math.max(0, (Number(vobj.in) || 0) - (Number(oldToolData.in) || 0));
      outTokens = Math.max(0, (Number(vobj.out) || 0) - (Number(oldToolData.out) || 0));
      cacheReadTokens = Math.max(0, (Number(vobj.cache_read) || 0) - (Number(oldToolData.cache_read) || 0));
      cacheWriteTokens = Math.max(0, (Number(vobj.cache_write) || 0) - (Number(oldToolData.cache_write) || 0));
    } else if (isPostResetGrowth) {
      const postResetDelta = valTotal - lastSeen;
      if (postResetDelta > 0 && postResetDelta <= DAY_CAP) {
        eventTokens = postResetDelta;
        rawTokens = Math.max(0, (Number(vobj.raw_total) || valTotal) - (Number(lastSeenCounters?.raw_total) || lastSeen));
        normTokens = Math.max(0, (Number(vobj.norm) || valTotal) - (Number(lastSeenCounters?.norm) || lastSeen));
        inTokens = Math.max(0, (Number(vobj.in) || 0) - (Number(lastSeenCounters?.in) || 0));
        outTokens = Math.max(0, (Number(vobj.out) || 0) - (Number(lastSeenCounters?.out) || 0));
        cacheReadTokens = Math.max(0, (Number(vobj.cache_read) || 0) - (Number(lastSeenCounters?.cache_read) || 0));
        cacheWriteTokens = Math.max(0, (Number(vobj.cache_write) || 0) - (Number(lastSeenCounters?.cache_write) || 0));
        const baseStored = normalizedTokens[tool] || oldDeviceTokens[tool];
        if (baseStored) {
          normalizedTokens[tool] = normalizeToolTokens(tool, {
            ...baseStored,
            total: (Number(baseStored.total) || 0) + eventTokens,
            raw_total: (Number(baseStored.raw_total ?? baseStored.total) || 0) + (rawTokens || eventTokens),
            in: (Number(baseStored.in) || 0) + inTokens,
            out: (Number(baseStored.out) || 0) + outTokens,
            cache_read: (Number(baseStored.cache_read) || 0) + cacheReadTokens,
            cache_write: (Number(baseStored.cache_write) || 0) + cacheWriteTokens,
            cost: undefined,
            pricing_snapshot_date: undefined,
          });
        }
      }
    } else if (!hasBaseline && valTotal > 0) {
      const ht = historyData && (historyData[todayStr] as Record<string, any> | undefined)?.[tool];
      const hv = ht ? (typeof ht === 'object' ? (Number(ht.total) || 0) : (Number(ht) || 0)) : 0;
      if (hv > 0 && hv <= DAY_CAP) {
        eventTokens = hv;
        rawTokens = ht && typeof ht === 'object' ? (Number(ht.raw_total) || hv) : hv;
        const normalizedHistory = normalizeToolTokens(tool, ht);
        normTokens = Number(normalizedHistory.norm) || 0;
        inTokens = Number(normalizedHistory.in) || 0;
        outTokens = Number(normalizedHistory.out) || 0;
        cacheReadTokens = Number(normalizedHistory.cache_read) || 0;
        cacheWriteTokens = Number(normalizedHistory.cache_write) || 0;
      }
    }

    const nextWatermark: Record<string, any> = {};
    const effectiveStored = normalizedTokens[tool] || vobj;
    for (const counter of ['total', 'raw_total', 'norm', 'in', 'out', 'cache_read', 'cache_write']) {
      nextWatermark[counter] = Math.max(
        Number(oldToolData?.[counter]) || 0,
        Number(effectiveStored?.[counter]) || 0,
        Number(vobj[counter]) || 0,
      );
    }
    nextWatermark.last_seen = valTotal;
    nextWatermark.last_seen_counters = {
      total: valTotal,
      raw_total: Number(vobj.raw_total) || valTotal,
      norm: Number(vobj.norm) || valTotal,
      in: Number(vobj.in) || 0,
      out: Number(vobj.out) || 0,
      cache_read: Number(vobj.cache_read) || 0,
      cache_write: Number(vobj.cache_write) || 0,
    };
    watermarks[tool] = nextWatermark;

    if (eventTokens > 0 && eventTokens <= DAY_CAP) {
      const pricedEvent = normalizeToolTokens(tool, {
        total: rawTokens || eventTokens,
        raw_total: rawTokens || eventTokens,
        in: inTokens,
        out: outTokens,
        cache_read: cacheReadTokens,
        cache_write: cacheWriteTokens,
        model: vobj.model || modelFor(tool),
      });
      todayDeltaRows.push({
        user_id: userId,
        day: todayStr,
        device_id: deviceId,
        tool,
        model: pricedEvent.model || modelFor(tool),
        source: 'cumulative-delta-v2',
        event_ts: Date.now(),
        tokens: Math.floor(eventTokens),
        raw_tokens: Math.floor(rawTokens || eventTokens),
        norm_tokens: Math.floor(Number(pricedEvent.norm) || normTokens || eventTokens),
        in_tokens: Math.floor(inTokens),
        out_tokens: Math.floor(outTokens),
        cache_read_tokens: Math.floor(cacheReadTokens),
        cache_write_tokens: Math.floor(cacheWriteTokens),
        cost_usd: Number(pricedEvent.cost) || 0,
        pricing_estimated: Boolean(pricedEvent.pricing_estimated),
        pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
        day_signature: null,
      });
    }
  }

  if (todayDeltaRows.length) {
    await client.request('tr_daily_events', { method: 'POST', body: JSON.stringify(todayDeltaRows) }, { Prefer: 'return=minimal' });
  }

  // Save updated device row
  const nextDeviceTotal = Object.entries(normalizedTokens)
    .filter(([tool]) => tool !== 'total' && tool !== 'history')
    .reduce((acc, [, val]) => acc + (Number((val as any).total) || 0), 0);
  normalizedTokens.total = nextDeviceTotal;

  const updatedDeviceRecord = {
    user_id: userId,
    device_id: deviceId,
    tokens: normalizedTokens,
    watermarks,
    codex_ledger_version: excludesLegacyCodex ? 5 : (currentDeviceRow?.codex_ledger_version || 0),
    updated_at: nowIso,
  };
  await client.upsert('tr_devices', [updatedDeviceRecord], 'user_id,device_id');
  devicesById.set(deviceId, updatedDeviceRecord);

  // 5. Re-aggregate user lifetime profile across all devices + canonical Codex ledger
  const aggregatedTokens: Record<string, any> = {};
  const addToolTokens = (tool: string, raw: any) => {
    const value = normalizeToolTokens(tool, raw);
    if (!aggregatedTokens[tool]) {
      aggregatedTokens[tool] = {
        total: 0, raw_total: 0, norm: 0, in: 0, out: 0,
        cache_read: 0, cache_write: 0, cost: 0, turns: 0,
        model: value.model || 'unknown',
        models: {} as Record<string, { total: number; norm: number; cost: number }>,
      };
    }
    const target = aggregatedTokens[tool];
    const total = Number(value.total) || 0;
    const norm = Number.isFinite(Number(value.norm)) ? Number(value.norm) : total;
    const cost = Number(value.cost) || 0;
    target.total += total;
    target.raw_total += Number(value.raw_total ?? value.total) || 0;
    target.norm += norm;
    target.in += Number(value.in) || 0;
    target.out += Number(value.out) || 0;
    target.cache_read += Number(value.cache_read) || 0;
    target.cache_write += Number(value.cache_write) || 0;
    target.cost += cost;
    target.turns += Number(value.turns) || 0;
    if (value.model && value.model !== 'unknown' && (!target.model || target.model === 'unknown')) {
      target.model = value.model;
    }
    const incomingModels = value.models && typeof value.models === 'object' && !Array.isArray(value.models)
      ? Object.entries(value.models).filter(([, m]: [string, any]) => Number(m?.total) > 0)
      : [];
    if (incomingModels.length > 0) {
      const incomingModelTotal = incomingModels.reduce((sum, [, m]: [string, any]) => sum + (Number(m?.total) || 0), 0);
      for (const [mKey, mVal] of incomingModels as Array<[string, any]>) {
        const canonicalKey = normalizeModelId(mKey || tool).id;
        if (!target.models[canonicalKey]) target.models[canonicalKey] = { total: 0, norm: 0, cost: 0 };
        const mTotal = Number(mVal.total) || 0;
        const mNorm = Number(mVal.norm ?? mVal.total) || 0;
        const mCost = Number.isFinite(Number(mVal.cost))
          ? Number(mVal.cost)
          : (Number.isFinite(Number(mVal.out)) || Number.isFinite(Number(mVal.cache_read))
            ? Number(normalizeToolTokens(canonicalKey, { ...mVal, model: canonicalKey }).cost) || 0
            : (incomingModelTotal > 0 ? cost * (mTotal / incomingModelTotal) : 0));
        target.models[canonicalKey].total += mTotal;
        target.models[canonicalKey].norm += mNorm;
        target.models[canonicalKey].cost += mCost;
      }
    } else if (total > 0) {
      const modelKey = value.model || 'unknown';
      if (!target.models[modelKey]) target.models[modelKey] = { total: 0, norm: 0, cost: 0 };
      target.models[modelKey].total += total;
      target.models[modelKey].norm += norm;
      target.models[modelKey].cost += cost;
    }
  };

  const perToolEntries: Record<string, Array<{ deviceId: string; value: any }>> = Object.create(null);
  for (const dev of devicesById.values()) {
    const normalizedDevice = normalizeDeviceUpload(dev.tokens || {}, {
      hasCodexLedger: dev.codex_ledger_version === 5,
    });
    for (const [tool, value] of Object.entries(normalizedDevice)) {
      (perToolEntries[tool] ||= []).push({ deviceId: dev.device_id, value });
    }
  }
  for (const [tool, entries] of Object.entries(perToolEntries)) {
    const deduped: Array<{ deviceId: string; value: any }> = [];
    for (const entry of entries) {
      const matchIndex = deduped.findIndex((existing) => dedupSignaturesOverlap(existing.value?.dedup, entry.value?.dedup));
      if (matchIndex >= 0) {
        if ((Number(entry.value?.total) || 0) > (Number(deduped[matchIndex].value?.total) || 0)) {
          deduped[matchIndex] = entry;
        }
      } else {
        deduped.push(entry);
      }
    }
    for (const entry of deduped) addToolTokens(tool, entry.value);
  }

  if (codexSummary?.lifetime) {
    const life = codexSummary.lifetime;
    addToolTokens('codex', {
      total: Number(life.total) || 0,
      raw_total: Number(life.total) || 0,
      norm: Number(life.norm) || 0,
      in: Number(life.input_total) || 0,
      out: Number(life.output) || 0,
      cache_read: Number(life.cache_read) || 0,
      cache_write: Number(life.cache_write) || 0,
      cost: Number(life.cost) || 0,
      model: 'gpt-5.6-sol',
      pricing_estimated: Boolean(life.estimated),
      pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
      turns: canonicalTurnCount,
    });
    if (codexSummary.models && Object.keys(codexSummary.models).length > 0) {
      aggregatedTokens.codex.models = codexSummary.models;
    }
  }

  const finalTotal = Object.values(aggregatedTokens).reduce((acc, val) => acc + (Number(val.total) || 0), 0);
  aggregatedTokens.total = finalTotal;
  const metrics = rankMetricsFromTokens(aggregatedTokens);

  await client.patch(`tr_users?user_id=eq.${enc(userId)}`, {
    name: name || 'Anonymous Developer',
    image: image || '/icon-512x512.png',
    tokens: aggregatedTokens,
    metrics_total: metrics.total,
    metrics_norm: metrics.norm,
    metrics_cost: metrics.cost,
    updated_at: nowIso,
  });

  return {
    codex: codexSummary?.lifetime ? {
      total: Number(codexSummary.lifetime.total) || 0,
      norm: Number(codexSummary.lifetime.norm) || 0,
      cost: Number(codexSummary.lifetime.cost) || 0,
      turns: canonicalTurnCount,
    } : null,
    pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
  };
}

// ---------------------------------------------------------------------------
// Read paths: getUserRankData, getLeaderboard, getUserAnalytics
// ---------------------------------------------------------------------------
function userRowToRankData(row: any): UserRankData {
  const tokens = row.tokens && typeof row.tokens === 'object' ? { ...row.tokens } : { total: 0 };
  for (const [tool, value] of Object.entries(tokens)) {
    if (tool === 'total' || tool === 'history' || !value || typeof value !== 'object') continue;
    (value as any).in = Math.max(0, (Number((value as any).raw_total ?? (value as any).total) || 0) - (Number((value as any).out) || 0));
  }
  const metrics = rankMetricsFromTokens(tokens);
  return {
    userId: String(row.user_id),
    name: String(row.name || 'Anonymous Developer'),
    image: String(row.image || '/icon-512x512.png'),
    tokens,
    metrics,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function dailyRowToEvent(row: any): TimeseriesEvent {
  const total = Number(row.raw_tokens ?? row.tokens) || 0;
  const cacheRead = Number(row.cache_read_tokens) || 0;
  const cacheWrite = Number(row.cache_write_tokens) || 0;
  const norm = Number.isFinite(Number(row.norm_tokens))
    ? Number(row.norm_tokens)
    : Math.max(0, total - cacheRead - cacheWrite);
  return {
    timestamp: Number(row.event_ts) || new Date(`${row.day}T00:00:00.000Z`).getTime(),
    tool: String(row.tool || 'unknown'),
    model: String(row.model || 'unknown'),
    tokens: total,
    rawTokens: total,
    normTokens: norm,
    inTokens: Number(row.in_tokens) || 0,
    outTokens: Number(row.out_tokens) || 0,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    costUsd: Number(row.cost_usd) || 0,
    pricingEstimated: Boolean(row.pricing_estimated),
    pricingSnapshotDate: row.pricing_snapshot_date || PRICING_SNAPSHOT_DATE,
    cacheHit: cacheRead > 0,
    deviceId: row.device_id || undefined,
    source: row.source || undefined,
    ...(row.day_signature ? { daySignature: row.day_signature } : {}),
  };
}

export async function sbGetUserRankData(client: SupabaseRestClient, userId: string): Promise<UserRankData | null> {
  const rows = await client.select<any>(
    `tr_users?user_id=eq.${enc(userId)}&select=user_id,name,image,tokens,metrics_total,metrics_norm,metrics_cost,created_at,updated_at&limit=1`,
  );
  if (rows[0] && (Number(rows[0].metrics_total) > 0 || Number(rows[0].tokens?.total) > 0)) {
    return userRowToRankData(rows[0]);
  }
  const normQuery = String(userId || '').trim().toLowerCase();
  if (!normQuery) return null;
  const candidates = await client.selectAllPages<any>(
    'tr_users?metrics_total=gt.0&select=user_id,name,image,tokens,metrics_total,metrics_norm,metrics_cost,created_at,updated_at',
  );
  const matched = candidates.find((row) => String(row.name || '').trim().toLowerCase() === normQuery);
  return matched ? userRowToRankData(matched) : null;
}

export async function sbGetLeaderboard(
  client: SupabaseRestClient,
  limit = 100,
  time = 'all',
  metric: RankMetric = 'total',
  now = new Date(),
): Promise<UserRankData[]> {
  if (time === 'all') {
    const rows = await client.selectAllPages<any>(
      'tr_users?metrics_total=gt.0&select=user_id,name,image,tokens,metrics_total,metrics_norm,metrics_cost,created_at,updated_at',
    );
    return sortRankRows(rows.map(userRowToRankData), metric).slice(0, limit);
  }

  let days = 1;
  if (time === 'today') days = 1;
  else if (time === 'yesterday') days = 2;
  else if (time === '3d') days = 3;
  else if (time === '7d') days = 7;
  else if (time === '30d') days = 30;
  else if (time === '90d') days = 90;

  const endDay = time === 'yesterday' ? beijingDateNDaysAgo(1, now) : beijingDateString(now);
  const startDay = time === 'yesterday' ? endDay : beijingDateNDaysAgo(days - 1, now);

  const eventRows = await client.selectAllPages<any>(
    `tr_daily_events?day=gte.${enc(startDay)}&day=lte.${enc(endDay)}&order=day.asc,id.asc`,
  );
  if (!eventRows.length) return [];

  const eventsByUser = new Map<string, TimeseriesEvent[]>();
  for (const row of eventRows) {
    const uid = String(row.user_id);
    let list = eventsByUser.get(uid);
    if (!list) {
      list = [];
      eventsByUser.set(uid, list);
    }
    list.push(dailyRowToEvent(row));
  }

  const userIds = [...eventsByUser.keys()];
  const userRows = await client.selectAllPages<any>(
    `tr_users?user_id=in.${inList(userIds)}&select=user_id,name,image,created_at,updated_at`,
  );
  const userMap = new Map(userRows.map((u) => [String(u.user_id), u]));

  const aggregatedList: UserRankData[] = [];
  for (const [uid, events] of eventsByUser.entries()) {
    const base = userMap.get(uid);
    if (!base) continue;
    const aggregate = aggregateRankEvents(events);
    if (aggregate.metrics.total > 0) {
      aggregatedList.push({
        userId: uid,
        name: String(base.name || 'Anonymous Developer'),
        image: String(base.image || '/icon-512x512.png'),
        tokens: aggregate.tokens,
        metrics: aggregate.metrics,
        activeDays: aggregate.activeDays,
        createdAt: base.created_at,
        updatedAt: base.updated_at,
      });
    }
  }
  return sortRankRows(aggregatedList, metric).slice(0, limit);
}

export async function sbGetUserAnalytics(
  client: SupabaseRestClient,
  userId: string,
  days = 30,
  now = new Date(),
): Promise<TimeseriesEvent[]> {
  const endDay = beijingDateString(now);
  const startDay = beijingDateNDaysAgo(Math.max(0, days - 1), now);
  const rows = await client.selectAllPages<any>(
    `tr_daily_events?user_id=eq.${enc(userId)}&day=gte.${enc(startDay)}&day=lte.${enc(endDay)}&order=day.asc,id.asc`,
  );
  return rows.map(dailyRowToEvent);
}
