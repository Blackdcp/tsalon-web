import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { stageChunkedString, readChunkedString } from './redis-chunks.ts';
import { RANK_DATA_REVISION_KEY } from './rank-cache.ts';

import { PRICING_SNAPSHOT_DATE, normalizeModelId, priceUsage } from './token-pricing.mjs';
import { aggregateCanonicalTurns, reconcileDeviceTurns, restoreCanonicalEnvelope, validateTurnRecord, MAX_RECORDS } from './tokenrank-domain.mjs';

export interface CodexLedgerPayload {
  version: 5;
  full_sync: true;
  manifest_hash: string;
  records: Record<string, any>[];
}

export interface CodexLedgerSummary {
  lifetime: Record<string, number | boolean>;
  daily: Record<string, Record<string, number | boolean>>;
  models: Record<string, Record<string, number | boolean>>;
}

export interface RedisCommitOperations {
  renames?: Array<[string, string]>;
  deletes?: string[];
  sets?: Array<[string, string]>;
  zadds?: Array<[string, number, string]>;
  rpushes?: Array<[string, string[]]>;
  persists?: string[];
}

export interface SyncCodexLedgerOptions {
  commit?: (operations: RedisCommitOperations) => Promise<void>;
  pruneMissing?: boolean;
}

const COUNTERS = ['input_total', 'net_new_input', 'output', 'cache_read', 'cache_write', 'total', 'norm'];
const REDIS_CHUNK_SIZE = 500;
const GENERATION_STAGING_TTL_SECONDS = 24 * 60 * 60;
const GENERATION_READER_GRACE_SECONDS = 60 * 60;
const ACCOUNT_AUDIT_TTL_SECONDS = 120 * 24 * 60 * 60;
const ACCOUNT_AUDIT_WRITE_TIMEOUT_MS = 250;
const MAX_ACCOUNT_AUDIT_BYTES = 192 * 1024;
const MAX_ACCOUNT_AUDIT_USER_ID_LENGTH = 128;
const CODEX_LEDGER_TURNS_BLOB_SCHEMA = 'codex-ledger-turns-v2';
const CODEX_LEDGER_TURNS_BLOB_SUFFIX = ':turns:gzip-base64-v1';
const CODEX_LEDGER_TIMESERIES_BLOB_SCHEMA = 'codex-ledger-timeseries-v1';
const CODEX_LEDGER_TIMESERIES_BLOB_SUFFIX = ':timeseries:gzip-base64-v1';
const MAX_CODEX_LEDGER_TURNS_JSON_BYTES = 192 * 1024 * 1024;
const MAX_CODEX_LEDGER_TURNS_BASE64_LENGTH = Math.ceil(MAX_CODEX_LEDGER_TURNS_JSON_BYTES * 4 / 3) + 4;
const MAX_CODEX_LEDGER_TIMESERIES_JSON_BYTES = 128 * 1024 * 1024;
const MAX_CODEX_LEDGER_TIMESERIES_BASE64_LENGTH = Math.ceil(MAX_CODEX_LEDGER_TIMESERIES_JSON_BYTES * 4 / 3) + 4;
const CANONICAL_TURN_KEY = /^[a-f0-9]{64}$/;
const BEGIN_ACTIVE_COMPACTION_SCRIPT = `
-- codex-ledger-active-compaction-begin-v1
if redis.call('get', KEYS[1]) ~= ARGV[1] then return -1 end
if redis.call('exists', KEYS[2]) ~= 1 then return 0 end
if redis.call('exists', KEYS[3]) == 1 then return 2 end
local stored = redis.call('set', KEYS[3], ARGV[2], 'EX', ARGV[3], 'NX')
if stored then return 1 end
return 2
`;
const FINALIZE_ACTIVE_COMPACTION_SCRIPT = `
-- codex-ledger-active-compaction-finalize-v1
if redis.call('get', KEYS[1]) ~= ARGV[1] then return -1 end
if redis.call('get', KEYS[3]) ~= ARGV[2] then return 0 end
redis.call('persist', KEYS[3])
redis.call('del', KEYS[2])
return 1
`;
const CLEANUP_ACTIVE_COMPACTION_SCRIPT = `
-- codex-ledger-active-compaction-cleanup-v1
if redis.call('get', KEYS[1]) == ARGV[1]
  and redis.call('get', KEYS[3]) == ARGV[2] then
  return redis.call('del', KEYS[3])
end
return 0
`;
type RedisLike = any;
type CanonicalTurns = Record<string, any>;
type UsageAggregate = Record<string, any>;

export interface CodexLedgerGenerationState {
  devices: Record<string, {
    version: 5;
    manifest: { manifest_hash: string; turn_keys: string[] };
  }>;
  dates: string[];
}

export interface CodexLedgerView {
  generation: string | null;
  prefix: string | null;
  turns: CanonicalTurns;
  summary: CodexLedgerSummary | null;
  state: CodexLedgerGenerationState;
}

const generationTimeseriesByView = new WeakMap<CodexRankView, Promise<Record<string, string[]> | null>>();

export interface CodexAccountAudit {
  account_audit_key: string;
  lifetime_tokens: number;
  daily_buckets: Array<{ date: string; tokens: number }>;
  observed_at: string;
}

function validAuditDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validAuditInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function validObservedAt(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const observed = new Date(value);
  return !Number.isNaN(observed.getTime()) && observed.toISOString() === value;
}

function accountAuditSerializedBytes(audit: unknown): number {
  try {
    const serialized = JSON.stringify(audit);
    return typeof serialized === 'string' ? new TextEncoder().encode(serialized).byteLength : Number.POSITIVE_INFINITY;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function sanitizeAccountAudit(audit: unknown): CodexAccountAudit {
  if (!audit || typeof audit !== 'object' || Array.isArray(audit)
    || accountAuditSerializedBytes(audit) > MAX_ACCOUNT_AUDIT_BYTES) throw new Error('Invalid Codex account audit');
  const value = audit as Record<string, unknown>;
  const permitted = new Set(['account_audit_key', 'lifetime_tokens', 'daily_buckets', 'observed_at']);
  if (Object.keys(value).some((key) => !permitted.has(key))
    || typeof value.account_audit_key !== 'string'
    || !/^[a-f0-9]{64}$/i.test(value.account_audit_key)
    || !validAuditInteger(value.lifetime_tokens)
    || !Array.isArray(value.daily_buckets)
    || value.daily_buckets.length > 3_660
    || !validObservedAt(value.observed_at)) {
    throw new Error('Invalid Codex account audit');
  }
  const seenDates = new Set<string>();
  const daily_buckets = value.daily_buckets.map((bucket) => {
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) throw new Error('Invalid Codex account audit');
    const item = bucket as Record<string, unknown>;
    if (Object.keys(item).length !== 2 || !validAuditDate(item.date) || !validAuditInteger(item.tokens) || seenDates.has(item.date)) {
      throw new Error('Invalid Codex account audit');
    }
    seenDates.add(item.date);
    return { date: item.date, tokens: item.tokens };
  });
  return {
    account_audit_key: String(value.account_audit_key).toLowerCase(),
    lifetime_tokens: value.lifetime_tokens,
    daily_buckets,
    observed_at: new Date(value.observed_at).toISOString(),
  };
}

function validateAuditUserId(userId: unknown): asserts userId is string {
  if (typeof userId !== 'string' || userId.length > MAX_ACCOUNT_AUDIT_USER_ID_LENGTH || !/^[a-z0-9_-]+$/i.test(userId)) {
    throw new Error('Invalid Codex account audit');
  }
}

async function persistAccountAudit(redis: RedisLike, userId: string, sanitized: CodexAccountAudit): Promise<CodexAccountAudit> {
  await redis.set(
    `user:${userId}:codex:audit:${sanitized.account_audit_key}`,
    JSON.stringify(sanitized),
    'EX',
    ACCOUNT_AUDIT_TTL_SECONDS,
  );
  return sanitized;
}

export async function storeAccountAudit(redis: RedisLike, userId: string, audit: unknown): Promise<CodexAccountAudit> {
  validateAuditUserId(userId);
  return persistAccountAudit(redis, userId, sanitizeAccountAudit(audit));
}

export async function storeAccountAuditWithTimeout(
  redis: RedisLike,
  userId: string,
  audit: unknown,
  timeoutMs = ACCOUNT_AUDIT_WRITE_TIMEOUT_MS,
): Promise<CodexAccountAudit | null> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) return null;
  let sanitized: CodexAccountAudit;
  try {
    validateAuditUserId(userId);
    sanitized = sanitizeAccountAudit(audit);
  } catch {
    return null;
  }
  const write = persistAccountAudit(redis, userId, sanitized);
  // The response may win the timeout race; consume a late Redis rejection.
  void write.catch(() => {});
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      write,
      new Promise<null>((resolve) => { timeout = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
  } catch {
    return null;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function emptyAggregate(): UsageAggregate {
  return Object.fromEntries([...COUNTERS.map((counter) => [counter, 0]), ['cost', 0], ['estimated', false]]);
}

function addAggregate(target: UsageAggregate, usage: Record<string, any>, cost: number, estimated: boolean) {
  for (const counter of COUNTERS) target[counter] += Number(usage[counter]) || 0;
  target.cost += cost;
  target.estimated ||= estimated;
}

function canonicalDailyModels(canonical: CanonicalTurns): Record<string, Record<string, UsageAggregate>> {
  const days: Record<string, Record<string, UsageAggregate>> = Object.create(null);
  for (const envelope of Object.values(canonical)) {
    const record = validateTurnRecord(envelope?.record) as Record<string, any> | null;
    if (!record) continue;
    const model = normalizeModelId(record.model);
    for (const [date, usage] of Object.entries(record.daily as Record<string, Record<string, any>>)) {
      days[date] ||= Object.create(null);
      days[date][model.id] ||= emptyAggregate();
      const price = priceUsage(record.model, usage.pricing_tiers);
      addAggregate(days[date][model.id], usage, price.usd, price.estimated);
    }
  }
  return days;
}

function emptyGenerationState(): CodexLedgerGenerationState {
  return { devices: Object.create(null), dates: [] };
}

function generationPointerKey(userId: string) {
  return `user:${userId}:codex:active-generation`;
}

function generationPrefix(userId: string, generation: string) {
  return `user:${userId}:codex:generation:${generation}`;
}

function parseJsonObject(raw: string | null): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseTurns(raw: Record<string, string>): CanonicalTurns {
  const turns: CanonicalTurns = Object.create(null);
  for (const [field, value] of Object.entries(raw || {})) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) turns[field] = parsed;
    } catch { /* a later authoritative upload repairs malformed legacy data */ }
  }
  return turns;
}

function generationTurnsBlobKey(prefix: string) {
  return `${prefix}${CODEX_LEDGER_TURNS_BLOB_SUFFIX}`;
}

function generationTimeseriesBlobKey(prefix: string) {
  return `${prefix}${CODEX_LEDGER_TIMESERIES_BLOB_SUFFIX}`;
}

function serializeTurnsBlob(turns: CanonicalTurns): string {
  // Winner/source_devices are derived from the full per-device versions. Keep
  // each original version once on disk and rebuild the envelope when reading.
  const stored = Object.fromEntries(Object.entries(turns).map(([key, value]) => [key, { device_versions: value.device_versions }]));
  const serialized = JSON.stringify({ schema: CODEX_LEDGER_TURNS_BLOB_SCHEMA, turns: stored });
  if (Buffer.byteLength(serialized) > MAX_CODEX_LEDGER_TURNS_JSON_BYTES) {
    throw new Error('Codex ledger turns blob is too large');
  }
  return gzipSync(serialized, { level: 1 }).toString('base64');
}

function isStrictBase64(raw: string): boolean {
  if (!raw || raw.length % 4 !== 0) return false;
  const padding = raw.endsWith('==') ? 2 : raw.endsWith('=') ? 1 : 0;
  for (let index = 0; index < raw.length - padding; index += 1) {
    const code = raw.charCodeAt(index);
    if (!((code >= 65 && code <= 90) || (code >= 97 && code <= 122)
      || (code >= 48 && code <= 57) || code === 43 || code === 47)) return false;
  }
  return true;
}

function parseTurnsBlob(raw: string): CanonicalTurns {
  try {
    if (!raw || raw.length > MAX_CODEX_LEDGER_TURNS_BASE64_LENGTH
      || !isStrictBase64(raw)) throw new Error('invalid base64');
    const compressed = Buffer.from(raw, 'base64');
    if (compressed.toString('base64') !== raw) throw new Error('non-canonical base64');
    const decoded = gunzipSync(compressed, { maxOutputLength: MAX_CODEX_LEDGER_TURNS_JSON_BYTES });
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
      || Object.keys(parsed).length !== 2
      || ![CODEX_LEDGER_TURNS_BLOB_SCHEMA, 'codex-ledger-turns-v1'].includes(parsed.schema)
      || !parsed.turns || typeof parsed.turns !== 'object' || Array.isArray(parsed.turns)) {
      throw new Error('invalid schema');
    }
    const turns: CanonicalTurns = Object.create(null);
    for (const [turnKey, envelope] of Object.entries(parsed.turns as Record<string, unknown>)) {
      if (!CANONICAL_TURN_KEY.test(turnKey)
        || !envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
        throw new Error('invalid turn envelope');
      }
      const restored = parsed.schema === CODEX_LEDGER_TURNS_BLOB_SCHEMA ? restoreCanonicalEnvelope(envelope) : envelope;
      if (!restored) throw new Error('invalid stored device versions');
      turns[turnKey] = restored;
    }
    return turns;
  } catch {
    throw new Error('Invalid Codex ledger turns blob');
  }
}

function serializeTimeseriesBlob(timeseries: Map<string, string[]>): string {
  const dates = Object.fromEntries(timeseries);
  const serialized = JSON.stringify({ schema: CODEX_LEDGER_TIMESERIES_BLOB_SCHEMA, dates });
  if (Buffer.byteLength(serialized) > MAX_CODEX_LEDGER_TIMESERIES_JSON_BYTES) {
    throw new Error('Codex ledger timeseries blob is too large');
  }
  return gzipSync(serialized, { level: 1 }).toString('base64');
}

function parseTimeseriesBlob(raw: string): Record<string, string[]> {
  try {
    if (!raw || raw.length > MAX_CODEX_LEDGER_TIMESERIES_BASE64_LENGTH
      || !isStrictBase64(raw)) throw new Error('invalid base64');
    const compressed = Buffer.from(raw, 'base64');
    if (compressed.toString('base64') !== raw) throw new Error('non-canonical base64');
    const decoded = gunzipSync(compressed, { maxOutputLength: MAX_CODEX_LEDGER_TIMESERIES_JSON_BYTES });
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
      || Object.keys(parsed).length !== 2
      || parsed.schema !== CODEX_LEDGER_TIMESERIES_BLOB_SCHEMA
      || !parsed.dates || typeof parsed.dates !== 'object' || Array.isArray(parsed.dates)) {
      throw new Error('invalid schema');
    }
    const dates: Record<string, string[]> = Object.create(null);
    for (const [date, events] of Object.entries(parsed.dates as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)
        || !Array.isArray(events)
        || events.some((event) => typeof event !== 'string')) {
        throw new Error('invalid timeseries events');
      }
      dates[date] = events;
    }
    return dates;
  } catch {
    throw new Error('Invalid Codex ledger timeseries blob');
  }
}

async function loadGenerationTimeseries(
  redis: RedisLike,
  prefix: string,
): Promise<Record<string, string[]> | null> {
  const rawBlob = await readChunkedString(redis, generationTimeseriesBlobKey(prefix)) as string | null;
  return rawBlob === null ? null : parseTimeseriesBlob(rawBlob);
}

function parseGenerationState(raw: string | null): CodexLedgerGenerationState {
  const parsed = parseJsonObject(raw);
  const state = emptyGenerationState();
  if (!parsed) return state;
  if (parsed.devices && typeof parsed.devices === 'object' && !Array.isArray(parsed.devices)) {
    for (const [deviceId, device] of Object.entries(parsed.devices as Record<string, any>)) {
      if (!deviceId || device?.version !== 5 || !device.manifest
        || typeof device.manifest.manifest_hash !== 'string'
        || !Array.isArray(device.manifest.turn_keys)) continue;
      state.devices[deviceId] = {
        version: 5,
        manifest: {
          manifest_hash: device.manifest.manifest_hash,
          turn_keys: device.manifest.turn_keys.filter((key: unknown) => typeof key === 'string'),
        },
      };
    }
  }
  if (Array.isArray(parsed.dates)) {
    state.dates = [...new Set(parsed.dates.filter((date: unknown) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)))].sort();
  }
  return state;
}

async function readLegacyGenerationState(redis: RedisLike, userId: string): Promise<CodexLedgerGenerationState> {
  const state = emptyGenerationState();
  const prefix = `user:${userId}:device:`;
  const suffix = ':codex-ledger-version';
  const versionKeys = await scanKeys(redis, `${prefix}*${suffix}`);
  for (const key of versionKeys) {
    const deviceId = key.slice(prefix.length, -suffix.length);
    if (!deviceId || await redis.get(key) !== '5') continue;
    const manifest = parseJsonObject(await redis.get(`${prefix}${deviceId}:codex-manifest`));
    state.devices[deviceId] = {
      version: 5,
      manifest: {
        manifest_hash: typeof manifest?.manifest_hash === 'string' ? manifest.manifest_hash : '',
        turn_keys: Array.isArray(manifest?.turn_keys)
          ? manifest.turn_keys.filter((turnKey: unknown) => typeof turnKey === 'string')
          : [],
      },
    };
  }
  return state;
}

export async function readCodexLedgerView(redis: RedisLike, userId: string): Promise<CodexLedgerView> {
  // Resolve the pointer exactly once. Published generation keys are immutable
  // except for the one-time legacy turns compaction handled below.
  const generation = await redis.get(generationPointerKey(userId));
  if (generation) {
    const prefix = generationPrefix(userId, generation);
    const [rawTurnsBlob, rawSummary, rawState] = await Promise.all([
      readChunkedString(redis, generationTurnsBlobKey(prefix)),
      readChunkedString(redis, `${prefix}:summary`),
      readChunkedString(redis, `${prefix}:state`),
    ]);
    let turns: CanonicalTurns;
    if (rawTurnsBlob !== null) {
      turns = parseTurnsBlob(rawTurnsBlob);
    } else {
      const rawTurns = await redis.hgetall(`${prefix}:turns`);
      // Compaction publishes the blob before deleting the Hash. Re-read after
      // HGETALL so a reader spanning that transition cannot observe no turns.
      const compactedBlob = await readChunkedString(redis, generationTurnsBlobKey(prefix));
      turns = compactedBlob === null ? parseTurns(rawTurns) : parseTurnsBlob(compactedBlob);
    }
    return {
      generation,
      prefix,
      turns,
      summary: coherentSummary(rawSummary),
      state: parseGenerationState(rawState),
    };
  }

  const [rawTurns, rawSummary, state] = await Promise.all([
    redis.hgetall(`user:${userId}:codex:turns`),
    redis.get(`user:${userId}:codex:summary`),
    readLegacyGenerationState(redis, userId),
  ]);
  return {
    generation: null,
    prefix: null,
    turns: parseTurns(rawTurns),
    summary: coherentSummary(rawSummary),
    state,
  };
}

export async function readCodexLedgerTimeseries(
  redis: RedisLike,
  userId: string,
  date: string,
  view?: CodexRankView,
): Promise<string[]> {
  const resolved = view ?? await readCodexRankView(redis, userId);
  const legacy = await redis.lrange(`user:${userId}:timeseries:${date}`, 0, -1) as string[];
  if (!resolved.generation || !resolved.prefix) return coherentLedgerEvents(legacy);

  const migratedDevices = new Set(Object.keys(resolved.state.devices));
  const kept = legacy.filter((raw) => {
    const event = parseEvent(raw);
    if (!event) return true;
    if (event.source === 'codex-ledger-v5') return false;
    // Codex v5 ledger supersedes native `codex` events only; `codex_proxy`
    // (OpenCodex / CodexManager proxy traffic) is never in the v5 ledger.
    return !(migratedDevices.has(String(event.deviceId || ''))
      && event.tool === 'codex');
  });
  let pendingTimeseries = generationTimeseriesByView.get(resolved);
  if (!pendingTimeseries) {
    pendingTimeseries = loadGenerationTimeseries(redis, resolved.prefix);
    generationTimeseriesByView.set(resolved, pendingTimeseries);
  }
  const generationTimeseries = await pendingTimeseries;
  const canonical = generationTimeseries === null
    ? await redis.lrange(`${resolved.prefix}:timeseries:${date}`, 0, -1) as string[]
    : generationTimeseries[date] ?? [];
  return [...kept, ...coherentLedgerEvents(canonical)];
}

export async function replaceRedisList(
  redis: RedisLike,
  key: string,
  values: string[],
  commit?: (operations: RedisCommitOperations) => Promise<void>,
) {
  if (!values.length) {
    if (commit) await commit({ deletes: [key] });
    else await redis.del(key);
    return;
  }
  const tempKey = `${key}:tmp:${randomUUID()}`;
  try {
    await redis.del(tempKey);
    for (let start = 0; start < values.length; start += REDIS_CHUNK_SIZE) {
      const pipeline = redis.pipeline();
      pipeline.rpush(tempKey, ...values.slice(start, start + REDIS_CHUNK_SIZE));
      // A failed/abandoned replacement must not leave an unbounded staging
      // list behind.  The successful publish explicitly PERSISTs the renamed
      // live key below, so historical data does not inherit this staging TTL.
      pipeline.expire(tempKey, GENERATION_STAGING_TTL_SECONDS);
      await executePipeline(pipeline);
    }
    if (commit) await commit({ renames: [[tempKey, key]], persists: [key] });
    else {
      await redis.rename(tempKey, key);
      await redis.persist(key);
    }
  } catch (error) {
    try { await redis.del(tempKey); } catch { /* best effort */ }
    throw error;
  }
}

async function executePipeline(pipeline: any) {
  const replies = await pipeline.exec();
  if (!Array.isArray(replies)) throw new Error('Redis pipeline returned no replies');
  const failed = replies.find(([error]) => error);
  if (failed) throw failed[0];
}

function parseEvent(raw: string) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function buildCodexLedgerTimeseries(canonical: CanonicalTurns): Map<string, string[]> {
  const byDate = new Map<string, string[]>();
  for (const [date, models] of Object.entries(canonicalDailyModels(canonical))) {
    byDate.set(date, Object.entries(models).map(([model, usage]) => JSON.stringify({
      timestamp: new Date(date + 'T00:00:00.000Z').getTime(),
      tool: 'codex', model, tokens: usage.norm, rawTokens: usage.total,
      normTokens: usage.norm, inTokens: usage.net_new_input, outTokens: usage.output,
      cacheReadTokens: usage.cache_read, cacheWriteTokens: usage.cache_write,
      cacheHit: usage.cache_read > 0, source: 'codex-ledger-v5',
      costUsd: usage.cost, pricingEstimated: usage.estimated,
      pricingSnapshotDate: PRICING_SNAPSHOT_DATE,
    })));
  }
  return byDate;
}

// Account snapshots used to overwrite total alone. Rebuild the read view from
// the original daily counters, without rewriting records or loading all turns.
function coherentSummary(raw: string | null): CodexLedgerSummary | null {
  const summary = parseJsonObject(raw) as CodexLedgerSummary | null;
  const completeCounters = (usage: Record<string, any>) => usage &&
    ['input_total', 'net_new_input', 'output', 'cache_read', 'cache_write'].every(key =>
      typeof usage[key] === 'number' && Number.isFinite(usage[key]) && Number(usage[key]) >= 0);
  if (!summary?.daily || !completeCounters(summary.lifetime)
    || !Object.values(summary.daily).every(completeCounters)) return summary;
  const lifetime = emptyAggregate();
  const daily: CodexLedgerSummary['daily'] = Object.create(null);
  for (const [date, source] of Object.entries(summary.daily)) {
    const usage: UsageAggregate = { ...source, total: Number(source.input_total) + Number(source.output),
      norm: Number(source.net_new_input) + Number(source.output) };
    if (usage.total === 0) continue; // audit-only dates have no measured usage
    daily[date] = usage;
    addAggregate(lifetime, usage, Number(usage.cost) || 0, Boolean(usage.estimated));
  }
  return { ...summary, lifetime, daily };
}

function coherentLedgerEvents(events: string[]): string[] {
  return events.flatMap(raw => {
    const event = parseEvent(raw);
    if (event?.source !== 'codex-ledger-v5') return [raw];
    if (!['normTokens', 'cacheReadTokens', 'cacheWriteTokens'].every(key =>
      typeof event[key] === 'number' && Number.isFinite(event[key]) && event[key] >= 0)) return [raw];
    const total = (Number(event.normTokens) || 0) + (Number(event.cacheReadTokens) || 0)
      + (Number(event.cacheWriteTokens) || 0);
    return total > 0 ? [JSON.stringify({ ...event, rawTokens: total })] : [];
  });
}

interface CodexRankState {
  devices: Record<string, { version: 5 }>;
  dates: string[];
}

export type CodexRankView = Omit<CodexLedgerView, 'turns' | 'state'> & { state: CodexRankState };

function projectRankState(state: CodexLedgerGenerationState): CodexRankState {
  const devices: CodexRankState['devices'] = Object.create(null);
  for (const deviceId of Object.keys(state.devices)) devices[deviceId] = { version: 5 };
  return { devices, dates: state.dates };
}

function serializeRankState(state: CodexRankState) {
  return JSON.stringify({ schema: 1, ...state });
}

function parseRankState(raw: string | null): CodexRankState | null {
  const parsed = parseJsonObject(raw);
  if (parsed?.schema !== 1 || !parsed.devices || typeof parsed.devices !== 'object'
    || Array.isArray(parsed.devices) || !Array.isArray(parsed.dates)
    || !parsed.dates.every((date: unknown) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date))) return null;
  const devices: CodexRankState['devices'] = Object.create(null);
  for (const [id, device] of Object.entries(parsed.devices as Record<string, any>)) {
    if (!id || device?.version !== 5) return null;
    devices[id] = { version: 5 };
  }
  return { devices, dates: [...new Set<string>(parsed.dates)].sort() };
}

async function readRankState(redis: RedisLike, prefix: string): Promise<CodexRankState> {
  const key = prefix + ':rank-state:v1';
  const projected = parseRankState(await redis.get(key));
  if (projected) return projected;
  // Older immutable generations have no projection yet. Read their manifest
  // once, preserve it exactly, and cache only the derived display metadata.
  const state = projectRankState(parseGenerationState(await readChunkedString(redis, prefix + ':state')));
  try { await redis.set(key, serializeRankState(state), 'EX', GENERATION_READER_GRACE_SECONDS); }
  catch { /* Old generations must remain readable with read-only credentials. */ }
  return state;
}

export async function readCodexRankView(redis: RedisLike, userId: string): Promise<CodexRankView> {
  const generation = await redis.get(generationPointerKey(userId));
  if (generation) {
    const prefix = generationPrefix(userId, generation);
    const [summary, state] = await Promise.all([
      readChunkedString(redis, prefix + ':summary'), readRankState(redis, prefix),
    ]);
    return { generation, prefix, summary: coherentSummary(summary), state };
  }
  const [summary, state] = await Promise.all([
    redis.get('user:' + userId + ':codex:summary'), readLegacyGenerationState(redis, userId),
  ]);
  return { generation: null, prefix: null, summary: coherentSummary(summary), state: projectRankState(state) };
}

async function scanKeys(redis: RedisLike, pattern: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [next, found] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
    cursor = next;
    keys.push(...found);
  } while (cursor !== '0');
  return keys;
}

async function expireInactiveGenerations(redis: RedisLike, userId: string, activePrefix: string) {
  const keys = await scanKeys(redis, `user:${userId}:codex:generation:*`);
  const inactive = keys.filter((key) => !key.startsWith(`${activePrefix}:`));
  for (let start = 0; start < inactive.length; start += REDIS_CHUNK_SIZE) {
    const pipeline = redis.pipeline();
    for (const key of inactive.slice(start, start + REDIS_CHUNK_SIZE)) {
      pipeline.expire(key, GENERATION_READER_GRACE_SECONDS, 'NX');
    }
    await executePipeline(pipeline);
  }
}

async function compactActiveLegacyGeneration(redis: RedisLike, userId: string, view: CodexLedgerView) {
  if (!view.generation || !view.prefix) return;
  const pointerKey = generationPointerKey(userId);
  const turnsHashKey = `${view.prefix}:turns`;
  const turnsBlobKey = generationTurnsBlobKey(view.prefix);
  const existingBlob = await readChunkedString(redis, turnsBlobKey);
  if (existingBlob !== null) {
    parseTurnsBlob(existingBlob);
    return;
  }
  if (await redis.exists(turnsHashKey) !== 1) return;

  const serialized = serializeTurnsBlob(view.turns);
  const started = await redis.eval(
    BEGIN_ACTIVE_COMPACTION_SCRIPT,
    3,
    pointerKey,
    turnsHashKey,
    turnsBlobKey,
    view.generation,
    serialized,
    GENERATION_STAGING_TTL_SECONDS,
  );
  if (started === -1) throw new Error('Codex ledger active generation changed during compaction');
  if (started === 0) {
    const completedBlob = await readChunkedString(redis, turnsBlobKey);
    if (completedBlob !== null) {
      parseTurnsBlob(completedBlob);
      return;
    }
    throw new Error('Codex ledger active generation storage changed during compaction');
  }
  if (started === 2) {
    const winningBlob = await readChunkedString(redis, turnsBlobKey);
    if (winningBlob === null) throw new Error('Codex ledger active generation storage changed during compaction');
    parseTurnsBlob(winningBlob);
    return;
  }
  if (started !== 1) throw new Error('Failed to begin active Codex ledger compaction');

  const stored = await readChunkedString(redis, turnsBlobKey);
  try {
    if (stored !== serialized) throw new Error('blob mismatch');
    parseTurnsBlob(stored);
  } catch {
    try {
      await redis.eval(
        CLEANUP_ACTIVE_COMPACTION_SCRIPT,
        3,
        pointerKey,
        turnsHashKey,
        turnsBlobKey,
        view.generation,
        serialized,
      );
    } catch { /* the legacy hash remains authoritative */ }
    throw new Error('Failed to verify active Codex ledger compaction');
  }

  const finalized = await redis.eval(
    FINALIZE_ACTIVE_COMPACTION_SCRIPT,
    3,
    pointerKey,
    turnsHashKey,
    turnsBlobKey,
    view.generation,
    serialized,
  );
  if (finalized === -1) throw new Error('Codex ledger active generation changed during compaction');
  if (finalized !== 1) throw new Error('Failed to persist active Codex ledger compaction');
}

function jsonEquivalent(left: unknown, right: unknown): boolean {
  try { return JSON.stringify(left) === JSON.stringify(right); } catch { return false; }
}

// The pre-generation v5 layout is only a compatibility reader.  It can be
// removed after a successful generation publish, but never merely because a
// new pointer exists: malformed or unparsed legacy values stay untouched for
// manual recovery.  This keeps migration lossless while reclaiming the old
// hash/summary and per-device manifest copies.
async function cleanMigratedLegacyCodexStorage(
  redis: RedisLike,
  userId: string,
  canonical: CanonicalTurns,
  state: CodexLedgerGenerationState,
  summary: CodexLedgerSummary,
) {
  const deletes: string[] = [];
  const turnsKey = `user:${userId}:codex:turns`;
  const rawTurns = await redis.hgetall(turnsKey);
  const parsedTurns = parseTurns(rawTurns);
  const rawTurnKeys = Object.keys(rawTurns);
  // parseTurns intentionally drops malformed records.  Only delete a legacy
  // hash when every stored field was parsed and represented in the new view.
  if (rawTurnKeys.length > 0 && Object.keys(parsedTurns).length === rawTurnKeys.length
    && rawTurnKeys.every((turnKey) => canonical[turnKey] !== undefined)) {
    deletes.push(turnsKey);
  }

  const summaryKey = `user:${userId}:codex:summary`;
  const rawSummary = await redis.get(summaryKey);
  if (rawSummary !== null && jsonEquivalent(parseJsonObject(rawSummary), summary)) deletes.push(summaryKey);

  const devicePrefix = `user:${userId}:device:`;
  const versionSuffix = ':codex-ledger-version';
  const versionKeys = await scanKeys(redis, `${devicePrefix}*${versionSuffix}`);
  for (const versionKey of versionKeys) {
    const deviceId = versionKey.slice(devicePrefix.length, -versionSuffix.length);
    const manifestKey = `${devicePrefix}${deviceId}:codex-manifest`;
    const rawVersion = await redis.get(versionKey);
    const rawManifest = await redis.get(manifestKey);
    const manifest = parseJsonObject(rawManifest);
    if (rawVersion === '5' && manifest !== null
      && jsonEquivalent(manifest, state.devices[deviceId]?.manifest)) {
      deletes.push(versionKey, manifestKey);
    }
  }
  if (deletes.length) await redis.del(...deletes);
}

export async function syncCodexLedger(
  redis: RedisLike,
  userId: string,
  deviceId: string,
  payload: CodexLedgerPayload,
  options: SyncCodexLedgerOptions = {},
): Promise<CodexLedgerSummary> {
  if (!payload || payload.version !== 5 || payload.full_sync !== true
    || !Array.isArray(payload.records) || payload.records.length > MAX_RECORDS
    || !/^[a-f0-9]{64}$/.test(payload.manifest_hash)) {
    throw new Error('Invalid Codex ledger payload');
  }
  const rawTurnKeys = payload.records.map((record) => record?.turn_key);
  if (rawTurnKeys.some((turnKey) => typeof turnKey !== 'string' || !/^[a-f0-9]{64}$/.test(turnKey))
    || new Set(rawTurnKeys).size !== rawTurnKeys.length) {
    throw new Error('Invalid Codex ledger payload');
  }
  const expectedManifestHash = createHash('sha256')
    .update([...rawTurnKeys].sort().join('\n'))
    .digest('hex');
  if (payload.manifest_hash !== expectedManifestHash) throw new Error('Invalid Codex ledger payload');

  const previousView = await readCodexLedgerView(redis, userId);
  let existing = previousView.turns;
  // Reconciliation validates and owns its copies. Check here without retaining
  // another complete normalized ledger alongside the request and old view.
  for (const record of payload.records) if (!validateTurnRecord(record)) throw new Error('Invalid Codex ledger record');
  const validIncoming = payload.records;

  await compactActiveLegacyGeneration(redis, userId, previousView);

  const canonical = reconcileDeviceTurns(existing, deviceId, validIncoming, {
    pruneMissing: Boolean(options.pruneMissing),
  });
  previousView.turns = Object.create(null);
  existing = Object.create(null);
  const retainedTurnKeys = Object.entries(canonical as Record<string, any>)
    .filter(([, envelope]) => Object.hasOwn((envelope as any)?.device_versions || {}, deviceId))
    .map(([turnKey]) => turnKey)
    .sort();
  const manifest = {
    manifest_hash: payload.manifest_hash,
    turn_keys: retainedTurnKeys,
  };

  const summary = aggregateCanonicalTurns(canonical);
  const timeseries = buildCodexLedgerTimeseries(canonical);
  const nextState = emptyGenerationState();
  for (const [previousDeviceId, previousDevice] of Object.entries(previousView.state.devices)) {
    nextState.devices[previousDeviceId] = structuredClone(previousDevice);
  }
  nextState.devices[deviceId] = { version: 5, manifest };
  nextState.dates = [...timeseries.keys()].sort();

  const generation = randomUUID();
  const prefix = generationPrefix(userId, generation);
  const turnsBlobKey = generationTurnsBlobKey(prefix);
  const timeseriesBlobKey = generationTimeseriesBlobKey(prefix);
  const summaryKey = `${prefix}:summary`;
  const stateKey = `${prefix}:state`;
  const stagedKeys: string[] = [];
  let activationStarted = false;
  try {
    await stageChunkedString(redis, turnsBlobKey, serializeTurnsBlob(canonical), GENERATION_STAGING_TTL_SECONDS, stagedKeys);
    await stageChunkedString(redis, timeseriesBlobKey, serializeTimeseriesBlob(timeseries), GENERATION_STAGING_TTL_SECONDS, stagedKeys);
    await stageChunkedString(redis, summaryKey, JSON.stringify(summary), GENERATION_STAGING_TTL_SECONDS, stagedKeys);
    await stageChunkedString(redis, stateKey, JSON.stringify(nextState), GENERATION_STAGING_TTL_SECONDS, stagedKeys);
    await stageChunkedString(redis, prefix + ':rank-state:v1', serializeRankState(projectRankState(nextState)), GENERATION_STAGING_TTL_SECONDS, stagedKeys);

    const operations: RedisCommitOperations = {
      sets: [[generationPointerKey(userId), generation], [RANK_DATA_REVISION_KEY, randomUUID()]],
      persists: stagedKeys,
    };
    // After activation starts, a lost Redis response is ambiguous: the pointer
    // may already reference this generation. Never delete immutable generation
    // data in that state; an unreferenced generation is harmless staging garbage.
    activationStarted = true;
    if (options.commit) {
      await options.commit(operations);
    } else {
      const transaction = redis.multi();
      for (const [key, value] of operations.sets!) transaction.set(key, value);
      for (const key of stagedKeys) transaction.persist(key);
      await executePipeline(transaction);
    }
  } catch (error) {
    if (!activationStarted) {
      try { await redis.del(...stagedKeys); } catch { /* orphaned staging is invisible and safe */ }
    }
    throw error;
  }
  try { await expireInactiveGenerations(redis, userId, prefix); } catch { /* best-effort generation GC */ }
  try { await cleanMigratedLegacyCodexStorage(redis, userId, canonical, nextState, summary); } catch { /* migration cleanup is best-effort */ }
  return summary;
}
