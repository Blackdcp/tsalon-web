import { createHash, createHmac, randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import zlib, { gzipSync } from 'node:zlib';

const __ledgerDir = path.dirname(fileURLToPath(import.meta.url));
const MAX_WASM_STATE_DB_BYTES = 256 * 1024 * 1024;
let _ledgerSqlJs = null;
async function getLedgerSqlJs() {
  if (_ledgerSqlJs) return _ledgerSqlJs;
  const localRequire = createRequire(import.meta.url);
  const initSqlJs = localRequire('./sql-wasm.cjs');
  _ledgerSqlJs = await initSqlJs({
    locateFile: (f) => path.join(__ledgerDir, f),
  });
  return _ledgerSqlJs;
}

const COUNTERS = ['input_total', 'net_new_input', 'output', 'cache_read', 'cache_write', 'total', 'norm'];
const TIER_COUNTERS = ['net_new_input', 'cache_read', 'cache_write', 'output'];

export function encodeUploadPayload(payload) {
  const json = Buffer.from(JSON.stringify(payload));
  if (json.length > 64 * 1024 * 1024) throw new Error('Upload JSON exceeds 64 MiB; no records were dropped');
  // Always use Content-Encoding: gzip (never br). Vercel Edge WAF rejects
  // incoming POST requests with Content-Encoding: br with HTTP 415 before they
  // reach the serverless handler.
  let body = gzipSync(json);
  const encoding = 'gzip';
  if (body.length > 1024 * 1024) {
    const maxGz = gzipSync(json, { level: 9 });
    if (maxGz.length < body.length) body = maxGz;
  }
  // Stay below Vercel's 4.5 MB request boundary; preserve every record.
  if (body.length > 4 * 1024 * 1024) throw new Error('Compressed upload exceeds 4 MiB; no records were dropped');
  return { body, encoding, jsonBytes: json.length };
}

export async function sendUploadPayload(host, payload, fetcher = globalThis.fetch, onProgress = () => {}) {
  async function send(body, label) {
    const encoded = encodeUploadPayload(body);
    onProgress(`${label} (${encoded.encoding}, ${encoded.body.length} bytes).`);
    const response = await fetcher(`${host}/api/rank/upload/`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Encoding': encoded.encoding }, body: encoded.body,
    });
    const rawText = await response.text();
    let parsed = null;
    try { parsed = rawText ? JSON.parse(rawText) : null; } catch {}
    if (parsed && typeof parsed === 'object' && 'success' in parsed) {
      return parsed;
    }
    const edgeMessage = parsed?.message || parsed?.error?.message || (rawText ? rawText.slice(0, 200) : '');
    if (!response.ok) {
      return {
        success: false,
        status: response.status,
        message: edgeMessage ? `HTTP ${response.status}: ${edgeMessage}` : `HTTP ${response.status}`,
      };
    }
    return parsed ?? { success: false, status: response.status, message: 'Empty response from server' };
  }
  const records = payload.codex_ledger?.records;
  if (!Array.isArray(records) || records.length <= 30000) {
    try { encodeUploadPayload(payload); return await send(payload, `Uploading ${records?.length || 0} ledger records`); }
    catch (error) { if (!Array.isArray(records) || !/exceeds/.test(error.message)) throw error; }
  }
  if (records.length > 200000) throw new Error('Ledger exceeds 200000 records; no records were dropped');
  const parts = [];
  function split(chunk) {
    const json = Buffer.from(JSON.stringify(chunk));
    if (json.length <= 8 * 1024 * 1024 && gzipSync(json, { level: 1 }).length <= 2 * 1024 * 1024) {
      parts.push(chunk); return;
    }
    if (chunk.length <= 1) throw new Error('Ledger record exceeds upload capacity; no records were dropped');
    const middle = Math.ceil(chunk.length / 2);
    split(chunk.slice(0, middle)); split(chunk.slice(middle));
  }
  for (let start = 0; start < records.length; start += 10000) split(records.slice(start, start + 10000));
  if (parts.length > 64) throw new Error('Ledger exceeds batch capacity; no records were dropped');
  const id = randomUUID().replaceAll('-', '');
  for (let index = 0; index < parts.length; index++) {
    const result = await send({ token: payload.token, device_id: payload.device_id,
      upload_part: { id, index, count: parts.length, records: parts[index] } }, `Uploading part ${index + 1}/${parts.length}`);
    if (!result?.success || !result.staged) throw new Error(result?.message || 'Upload part was not accepted');
  }
  const commit = { ...payload, codex_ledger: { ...payload.codex_ledger, records: undefined, upload_id: id } };
  // Only staged commits have a durable idempotency receipt. Reuse the same ID
  // after a lost response instead of spending another daily success allowance.
  try { return await send(commit, `Committing ${records.length} complete ledger records`); }
  catch { return await send(commit, 'Retrying the same upload commit'); }
}

function derivedCounters(counters) {
  const input = counters.net_new_input + counters.cache_read + counters.cache_write;
  return { ...counters, input_total: input, total: input + counters.output,
    norm: counters.net_new_input + counters.output };
}
const CANONICAL_MODELS = new Set([
  'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna',
  'claude-fable-5', 'claude-3-5-sonnet', 'gemini-2.5-pro',
  'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6.1-terra',
  'gpt-6-astra', 'gpt-6-sol', 'gpt-6-terra', 'gpt-6-luna',
  'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini', 'codex-auto-review',
  'gpt-5.3-codex', 'gpt-5.2-codex', 'gpt-5.2', 'gpt-5.1-codex', 'gpt-5.1',
  'gpt-5-codex', 'gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'codex-mini',
  'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o3', 'o4-mini',
  'claude-opus-5-6', 'claude-sonnet-5-6',
  'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5', 'claude-sonnet-5',
  'claude-opus-4-8', 'claude-sonnet-4-8', 'claude-opus-4-7', 'claude-sonnet-4-7',
  'claude-opus-4-6', 'claude-sonnet-4-6', 'claude-opus-4-5', 'claude-sonnet-4-5', 'claude-haiku-4-5',
  'claude-opus-4', 'claude-sonnet-4', 'claude-3-7-sonnet', 'claude-3-5-haiku',
  'gemini-helium', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen-tiered', 'gemini-4-hydrogen',
  'gemini-3.5-pro', 'gemini-3.5-flash', 'gemini-3-pro', 'gemini-3-flash', 'gemini-2.5-flash',
  'deepseek-v4.1-flash', 'deepseek-v4.1-flash-offpeak',
  'deepseek-v4-pro', 'deepseek-v4', 'deepseek-flash', 'deepseek-chat', 'deepseek-reasoner', 'grok-4', 'grok-3',
]);
const MODEL_PREFIX_MAP = Object.freeze([
  ['gpt-6.3-astra', 'gpt-6.3-astra'], ['gpt-6.2-astra', 'gpt-6.2-astra'],
  ['gpt-6.2-sol', 'gpt-6.2-sol'], ['gpt-6.1-sol', 'gpt-6.1-sol'], ['gpt-6.1-terra', 'gpt-6.1-terra'],
  ['gpt-6-astra', 'gpt-6-astra'], ['gpt-6-sol', 'gpt-6-sol'],
  ['gpt-6-terra', 'gpt-6-terra'], ['gpt-6-luna', 'gpt-6-luna'],
  ['gpt-6.3', 'gpt-6.3-astra'], ['gpt-6.2', 'gpt-6.2-sol'], ['gpt-6.1', 'gpt-6.1-sol'], ['gpt-6', 'gpt-6-sol'],
  ['gpt-5.6-sol', 'gpt-5.6-sol'], ['gpt-5.6-terra', 'gpt-5.6-terra'], ['gpt-5.6-luna', 'gpt-5.6-luna'],
  ['gpt-5.5', 'gpt-5.5'], ['gpt-5.4-mini', 'gpt-5.4-mini'], ['gpt-5.4', 'gpt-5.4'],
  ['codex-auto-review', 'codex-auto-review'],
  ['gpt-5.3-codex', 'gpt-5.3-codex'], ['gpt-5.2-codex', 'gpt-5.2-codex'],
  ['gpt-5.2', 'gpt-5.2'], ['gpt-5.1-codex', 'gpt-5.1-codex'], ['gpt-5.1', 'gpt-5.1'],
  ['gpt-5-codex', 'gpt-5-codex'], ['gpt-5-mini', 'gpt-5-mini'], ['gpt-5-nano', 'gpt-5-nano'], ['gpt-5', 'gpt-5'],
  ['codex-mini', 'codex-mini'], ['gpt-4.1-mini', 'gpt-4.1-mini'], ['gpt-4.1', 'gpt-4.1'], ['gpt-4o', 'gpt-4o'],
  ['o4-mini', 'o4-mini'], ['o3', 'o3'],
  ['claude-opus-5-6', 'claude-opus-5-6'], ['claude-opus-5.6', 'claude-opus-5-6'],
  ['claude-sonnet-5-6', 'claude-sonnet-5-6'], ['claude-sonnet-5.6', 'claude-sonnet-5-6'],
  ['claude-opus-5-5', 'claude-opus-5-5'], ['claude-opus-5.5', 'claude-opus-5-5'],
  ['claude-sonnet-5-5', 'claude-sonnet-5-5'], ['claude-sonnet-5.5', 'claude-sonnet-5-5'],
  ['claude-opus-5', 'claude-opus-5'], ['claude-sonnet-5', 'claude-sonnet-5'],
  ['claude-opus-4-8', 'claude-opus-4-8'], ['claude-opus-4.8', 'claude-opus-4-8'],
  ['claude-sonnet-4-8', 'claude-sonnet-4-8'], ['claude-sonnet-4.8', 'claude-sonnet-4-8'],
  ['claude-opus-4-7', 'claude-opus-4-7'], ['claude-opus-4.7', 'claude-opus-4-7'],
  ['claude-sonnet-4-7', 'claude-sonnet-4-7'], ['claude-sonnet-4.7', 'claude-sonnet-4-7'],
  ['claude-opus-4-6', 'claude-opus-4-6'], ['claude-opus-4.6', 'claude-opus-4-6'],
  ['claude-sonnet-4-6', 'claude-sonnet-4-6'], ['claude-sonnet-4.6', 'claude-sonnet-4-6'],
  ['claude-opus-4-5', 'claude-opus-4-5'], ['claude-opus-4.5', 'claude-opus-4-5'],
  ['claude-sonnet-4-5', 'claude-sonnet-4-5'], ['claude-sonnet-4.5', 'claude-sonnet-4-5'],
  ['claude-haiku-4-5', 'claude-haiku-4-5'], ['claude-haiku-4.5', 'claude-haiku-4-5'],
  ['claude-opus-4', 'claude-opus-4'], ['claude-sonnet-4', 'claude-sonnet-4'],
  ['claude-3-7-sonnet', 'claude-3-7-sonnet'], ['claude-3.7-sonnet', 'claude-3-7-sonnet'],
  ['claude-3-5-sonnet', 'claude-3-5-sonnet'], ['claude-3.5-sonnet', 'claude-3-5-sonnet'],
  ['claude-3-5-haiku', 'claude-3-5-haiku'], ['claude-3.5-haiku', 'claude-3-5-haiku'],
  ['claude-fable-5', 'claude-fable-5'],
  ['gemini-4-helium', 'gemini-helium'], ['gemini-helium', 'gemini-helium'],
  ['gemini-4-neon', 'gemini-4-neon'], ['gemini-4-carbon', 'gemini-4-carbon'],
  ['gemini-4-hydrogen-tiered', 'gemini-4-hydrogen-tiered'], ['gemini-4-hydrogen', 'gemini-4-hydrogen'],
  ['gemini-3.5-pro', 'gemini-3.5-pro'], ['gemini-3.5-flash', 'gemini-3.5-flash'],
  ['gemini-3-pro', 'gemini-3-pro'], ['gemini-3-flash', 'gemini-3-flash'],
  ['gemini-2.5-pro', 'gemini-2.5-pro'], ['gemini-2.5-flash', 'gemini-2.5-flash'],
  ['deepseek-v4.1-flash-offpeak', 'deepseek-v4.1-flash-offpeak'],
  ['deepseek-v4.1-flash', 'deepseek-v4.1-flash'], ['deepseek-v4-1-flash', 'deepseek-v4.1-flash'],
  ['deepseek-v4-pro', 'deepseek-v4-pro'], ['deepseek-v4', 'deepseek-v4'], ['deepseek-flash', 'deepseek-flash'],
  ['deepseek-reasoner', 'deepseek-reasoner'], ['deepseek-r1', 'deepseek-reasoner'],
  ['deepseek-chat', 'deepseek-chat'], ['deepseek-v3', 'deepseek-chat'],
  ['grok-4', 'grok-4'], ['grok-3', 'grok-3'],
]);
const MODEL_ALIASES = Object.freeze({
  antigravity: 'gemini-2.5-pro',
  gemini: 'gemini-2.5-pro',
  claude: 'claude-3-5-sonnet',
  opencode: 'claude-3-5-sonnet',
  codex: 'gpt-5.6-sol',
  codex_proxy: 'gpt-5.6-sol',
  cursor: 'gpt-5.6-sol',
});

function positiveInt(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function nonNegativeSafeInt(value) {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function auditDate(value) {
  if (typeof value !== 'string') return null;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date ? null : date;
}

function sanitizeDailyBuckets(raw) {
  if (!Array.isArray(raw)) return [];
  const buckets = new Map();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const date = auditDate(item.date ?? item.day ?? item.startDate ?? item.start_time);
    const tokens = nonNegativeSafeInt(item.tokens ?? item.totalTokens ?? item.total_tokens ?? item.tokenCount);
    if (date === null || tokens === null) continue;
    buckets.set(date, tokens);
  }
  return [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, tokens]) => ({ date, tokens }));
}

function codexBinaryCandidates() {
  const candidates = [];
  if (process.env.CODEX_BINARY) candidates.push(process.env.CODEX_BINARY);
  candidates.push('codex');
  if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/ChatGPT.app/Contents/Resources/codex',
      '/Applications/ChatGPT.app/Contents/MacOS/codex',
    );
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA;
    const programFiles = process.env.ProgramFiles;
    if (localAppData) candidates.push(
      path.join(localAppData, 'Programs', 'ChatGPT', 'codex.exe'),
      path.join(localAppData, 'ChatGPT', 'codex.exe'),
    );
    if (programFiles) candidates.push(path.join(programFiles, 'ChatGPT', 'codex.exe'));
  }
  return [...new Set(candidates.filter(Boolean))];
}

function appServerRpc(binary) {
  const child = spawn(binary, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] });
  let nextId = 1;
  const pending = new Map();
  let buffer = '';
  const rejectAll = (error) => {
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  child.on('error', rejectAll);
  child.on('exit', () => rejectAll(new Error('Codex app-server exited')));
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (!message || typeof message.id !== 'number' || !pending.has(message.id)) continue;
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request.reject(new Error('Codex app-server request failed'));
      else request.resolve(message.result);
    }
  });
  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    try {
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
  return {
    initialize: () => request('initialize', { clientInfo: { name: 't-salon-token-agent', title: 'T Salon Token Agent', version: '5' } }),
    initialized: () => child.stdin.write(`${JSON.stringify({ method: 'initialized', params: {} })}\n`),
    readAccount: () => request('account/read', { refreshToken: false }),
    readUsage: () => request('account/usage/read'),
    close: async () => {
      child.kill();
    },
  };
}

async function withTimeout(promise, timeoutMs) {
  let timeout;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Codex audit timed out')), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

async function readFromAppServer(deadline) {
  let lastError = null;
  for (const binary of codexBinaryCandidates()) {
    let rpc;
    try {
      rpc = appServerRpc(binary);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('Codex audit timed out');
      await withTimeout(rpc.initialize(), remaining);
      rpc.initialized();
      return rpc;
    } catch (error) {
      lastError = error;
      await rpc?.close();
    }
  }
  throw lastError || new Error('Codex app-server is unavailable');
}

export async function readOfficialCodexAudit({ token, timeoutMs = 5000, rpc } = {}) {
  if (typeof token !== 'string' || !token || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return null;
  const deadline = Date.now() + Math.floor(timeoutMs);
  const remainingTimeout = () => Math.max(1, deadline - Date.now());
  let client = rpc;
  try {
    if (!client) client = await readFromAppServer(deadline);
    const accountResult = await withTimeout(client.readAccount(), remainingTimeout());
    const account = accountResult?.account ?? accountResult;
    const accountType = String(account?.type ?? account?.accountType ?? '').toLowerCase();
    const email = String(account?.email ?? '').trim().toLowerCase();
    if (accountType !== 'chatgpt' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    const usageResult = await withTimeout(client.readUsage(), remainingTimeout());
    const usage = usageResult?.usage ?? usageResult;
    const lifetimeTokens = nonNegativeSafeInt(usage?.summary?.lifetimeTokens ?? usage?.summary?.lifetime_tokens);
    if (lifetimeTokens === null) return null;
    return {
      account_audit_key: createHmac('sha256', token).update(email).digest('hex'),
      lifetime_tokens: lifetimeTokens,
      daily_buckets: sanitizeDailyBuckets(usage?.dailyUsageBuckets ?? usage?.daily_usage_buckets),
      observed_at: new Date().toISOString(),
    };
  } catch {
    console.warn('Codex official audit unavailable; continuing with local ledger upload.');
    return null;
  } finally {
    try {
      await client?.close?.();
    } catch {
      // Cleanup is best effort; an audit transport error must never affect upload.
    }
  }
}

export function normalizeCodexUsage(raw = {}) {
  const inputTotal = positiveInt(raw.input_tokens);
  const output = positiveInt(raw.output_tokens);
  const cacheRead = positiveInt(raw.cached_input_tokens ?? raw.cache_read_input_tokens);
  const cacheWrite = positiveInt(raw.cache_write_input_tokens);
  const total = inputTotal + output;
  const netNewInput = Math.max(0, inputTotal - cacheRead - cacheWrite);
  return {
    input_total: inputTotal,
    net_new_input: netNewInput,
    output,
    cache_read: cacheRead,
    cache_write: cacheWrite,
    total,
    norm: netNewInput + output,
  };
}

function usageDelta(current, previous) {
  if (!previous || current.total < previous.total) return current;
  // Component corrections may be negative. Clamp components, then recompute
  // derived counters so input + output always reconciles with the turn total.
  return derivedCounters(Object.fromEntries(COUNTERS.map((key) => [key, Math.max(0, current[key] - previous[key])])));
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function normalizeCachedModelId(raw) {
  const id = String(raw || '').trim().toLowerCase().split('/').at(-1) || '';
  if (!id || id.includes('@') || /\s/.test(id)) return 'unknown';
  if (id === 'gpt-5.6') return 'gpt-5.6-sol';
  if (CANONICAL_MODELS.has(id)) return id;
  if (Object.hasOwn(MODEL_ALIASES, id)) return MODEL_ALIASES[id];
  for (const [prefix, canonical] of MODEL_PREFIX_MAP) {
    if (id === prefix || id.startsWith(`${prefix}-`) || id.startsWith(`${prefix}_`) || id.startsWith(`${prefix}.`) || id.startsWith(`${prefix}:`)) {
      return canonical;
    }
  }
  return 'unknown';
}

function sanitizedCachedCounters(raw) {
  return derivedCounters(Object.fromEntries(COUNTERS.map((key) => [key, Number(raw?.[key]) || 0])));
}

function sanitizedCachedTiers(raw) {
  return {
    base: Object.fromEntries(TIER_COUNTERS.map((key) => [key, Number(raw?.base?.[key]) || 0])),
    long: Object.fromEntries(TIER_COUNTERS.map((key) => [key, Number(raw?.long?.[key]) || 0])),
  };
}

function sanitizedCachedRecord(raw) {
  if (!raw || typeof raw !== 'object'
    || typeof raw.turn_key !== 'string' || typeof raw.session_key !== 'string') return null;
  const daily = {};
  if (raw.daily && typeof raw.daily === 'object' && !Array.isArray(raw.daily)) {
    for (const [date, usage] of Object.entries(raw.daily)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !usage || typeof usage !== 'object') continue;
      daily[date] = {
        ...sanitizedCachedCounters(usage),
        pricing_tiers: sanitizedCachedTiers(usage.pricing_tiers),
      };
    }
  }
  return {
    turn_key: raw.turn_key,
    session_key: raw.session_key,
    model: normalizeCachedModelId(raw.model),
    ...sanitizedCachedCounters(raw),
    pricing_tiers: sanitizedCachedTiers(raw.pricing_tiers),
    daily,
  };
}

function sanitizedCachedRecords(raw) {
  if (!Array.isArray(raw)) return null;
  return raw.map(sanitizedCachedRecord).filter(Boolean);
}

function cachedCountersNeedRepair(records) {
  return Array.isArray(records) && records.some((record) =>
    [record, ...Object.values(record?.daily || {})].some((usage) => {
      const repaired = sanitizedCachedCounters(usage);
      return ['input_total', 'total', 'norm'].some((key) => Number(usage?.[key]) !== repaired[key]);
    }));
}

function emptyCounters() {
  return Object.fromEntries(COUNTERS.map((key) => [key, 0]));
}

function emptyTier() {
  return { net_new_input: 0, cache_read: 0, cache_write: 0, output: 0 };
}

function emptyDailyUsage() {
  return {
    ...emptyCounters(),
    pricing_tiers: { base: emptyTier(), long: emptyTier() },
  };
}

function addCounters(target, source) {
  for (const key of COUNTERS) target[key] += Number(source?.[key]) || 0;
}

function addTier(target, source) {
  for (const key of Object.keys(target)) target[key] += Number(source?.[key]) || 0;
}

function beijingDate(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function readTsalonConfig(home) {
  try {
    const configPath = path.join(home, '.tsalon', 'config.json');
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function splitEnvDirs(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw.split(path.delimiter).map((part) => part.trim()).filter(Boolean);
}

function safeRealpath(target) {
  try { return fs.realpathSync(target); } catch { return path.resolve(target); }
}

let _cachedWindowsDrives = null;
function getWindowsSecondaryDrives() {
  if (_cachedWindowsDrives) return _cachedWindowsDrives;
  const drives = [];
  if (process.platform === 'win32') {
    for (let code = 68; code <= 90; code++) { // D: through Z:
      const root = `${String.fromCharCode(code)}:\\`;
      try {
        if (fs.statSync(root).isDirectory()) drives.push(root);
      } catch {}
    }
  }
  _cachedWindowsDrives = drives;
  return drives;
}

let _cachedWslHomes = null;
function getRunningWslHomes() {
  if (_cachedWslHomes) return _cachedWslHomes;
  const homes = [];
  if (process.platform === 'win32') {
    try {
      // Only query currently running WSL2 distros so probing \\wsl.localhost
      // never cold-starts a stopped VM or hangs on machines without WSL.
      const raw = execFileSync('wsl.exe', ['-l', '--running', '-q'], {
        timeout: 900,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const decoded = raw.includes(0) ? raw.toString('utf16le') : raw.toString('utf8');
      const distros = decoded
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((s) => s.replace(/\0/g, '').trim())
        .filter(Boolean);
      for (const distro of distros) {
        const homeBase = `\\\\wsl.localhost\\${distro}\\home`;
        try {
          for (const entry of fs.readdirSync(homeBase, { withFileTypes: true })) {
            if (entry.isDirectory()) homes.push(path.join(homeBase, entry.name));
          }
        } catch {}
        const rootHome = `\\\\wsl.localhost\\${distro}\\root`;
        try {
          if (fs.statSync(rootHome).isDirectory()) homes.push(rootHome);
        } catch {}
      }
    } catch {}
  }
  _cachedWslHomes = homes;
  return homes;
}

export function isTempDirectoryPath(target) {
  if (!target || typeof target !== 'string') return false;
  const realTarget = safeRealpath(target).toLowerCase();
  const realTmp = safeRealpath(os.tmpdir()).toLowerCase();
  const tmpPrefix = realTmp.endsWith(path.sep) ? realTmp : `${realTmp}${path.sep}`;
  return realTarget === realTmp || realTarget.startsWith(tmpPrefix);
}

/**
 * Discover non-default secondary drive and running-WSL2 tool directories on
 * Windows without slow recursive disk walks. Automatically stays inert when
 * `home` is an isolated test temp directory unless `options.autoDiscover` or
 * explicit `driveRoots`/`wslHomes` overrides are passed.
 */
export function discoverExtraToolRoots(home, relPaths = [], options = {}) {
  if (process.env.TSALON_DISABLE_AUTO_DISCOVERY === '1') return [];
  const hasExplicitRoots = Array.isArray(options.driveRoots) || Array.isArray(options.wslHomes);
  const isRealHome = !isTempDirectoryPath(home)
    && safeRealpath(home).toLowerCase() === safeRealpath(os.homedir()).toLowerCase();
  if (!hasExplicitRoots && !options.autoDiscover && !(process.platform === 'win32' && isRealHome)) {
    return [];
  }
  const drives = Array.isArray(options.driveRoots) ? options.driveRoots : getWindowsSecondaryDrives();
  const wslHomes = Array.isArray(options.wslHomes) ? options.wslHomes : getRunningWslHomes();
  const found = [];
  const seen = new Set();
  const pushIfDir = (candidate) => {
    try {
      if (!fs.statSync(candidate).isDirectory()) return;
      const real = safeRealpath(candidate);
      const key = process.platform === 'win32' ? real.toLowerCase() : real;
      if (seen.has(key)) return;
      seen.add(key);
      found.push(candidate);
    } catch {}
  };
  for (const drive of drives) {
    for (const rel of relPaths) {
      pushIfDir(path.join(drive, rel));
    }
  }
  for (const wHome of wslHomes) {
    for (const rel of relPaths) {
      if (rel.startsWith('.')) pushIfDir(path.join(wHome, rel));
    }
  }
  return found;
}

export function resolveCodexRoots(home, options = {}) {
  const config = readTsalonConfig(home);
  const autoDiscovered = discoverExtraToolRoots(home, ['.codex', 'codex'], options);
  const candidates = [
    path.join(home, '.codex'),
    ...(process.env.CODEX_HOME ? [process.env.CODEX_HOME] : []),
    ...splitEnvDirs(process.env.TSALON_CODEX_DIRS),
    ...(Array.isArray(config.codexDirs) ? config.codexDirs : []),
    ...autoDiscovered,
    ...(Array.isArray(options.extraCodexDirs) ? options.extraCodexDirs : []),
  ];
  const seen = new Set();
  const roots = [];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const resolved = path.resolve(raw.trim());
    const real = safeRealpath(resolved);
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(key)) continue;
    seen.add(key);
    roots.push(resolved);
  }
  return roots;
}

const HAS_ZSTD = typeof zlib.zstdDecompressSync === 'function';

function findSessionFilesInRoots(codexRoots) {
  const files = [];
  const seenFiles = new Set();
  const seenDirs = new Set();
  let available = false;

  const visit = (current, isRoot) => {
    let realDir;
    try {
      realDir = fs.realpathSync(current);
    } catch {
      return false;
    }
    const dirKey = process.platform === 'win32' ? realDir.toLowerCase() : realDir;
    if (seenDirs.has(dirKey)) return true;
    seenDirs.add(dirKey);

    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      // Only a missing/unreadable root leaves `available = false`; nested
      // dangling symlinks or Windows junctions (e.g. pruned archive months)
      // must be skipped gracefully without poisoning the entire scan.
      return !isRoot;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          const st = fs.statSync(full);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
      }
      if (isDir) {
        visit(full, false);
      } else if (isFile && (entry.name.endsWith('.jsonl') || (HAS_ZSTD && entry.name.endsWith('.jsonl.zst')))) {
        const realFile = safeRealpath(full);
        const fileKey = process.platform === 'win32' ? realFile.toLowerCase() : realFile;
        if (!seenFiles.has(fileKey)) {
          seenFiles.add(fileKey);
          files.push(full);
        }
      }
    }
    return true;
  };

  for (const root of codexRoots) {
    const baseName = path.basename(root).toLowerCase();
    const scanDirs = (baseName === 'sessions' || baseName === 'archived_sessions')
      ? [root]
      : [path.join(root, 'sessions'), path.join(root, 'archived_sessions')];
    for (const dir of scanDirs) {
      let exists = false;
      try { exists = fs.statSync(dir).isDirectory(); } catch {}
      if (!exists) continue;
      if (visit(dir, true)) available = true;
    }
  }

  return { files: files.sort(), available, seenFiles };
}

function makeRecord(sessionId, turnId, model) {
  return {
    turn_key: hash(`${sessionId}|${turnId}`),
    session_key: hash(sessionId),
    model: normalizeCachedModelId(model),
    ...emptyCounters(),
    pricing_tiers: { base: emptyTier(), long: emptyTier() },
    daily: {},
  };
}

function endsInsideJsonString(text) {
  let quoted = false;
  let escaped = false;
  for (const char of text) {
    if (escaped) { escaped = false; continue; }
    if (quoted && char === '\\') { escaped = true; continue; }
    if (char === '"') quoted = !quoted;
  }
  return quoted;
}

async function parseSessionFile(filePath, relativePath, prefixBytes) {
  const records = new Map();
  let sessionId = null;
  let turnId = null;
  let model = null;
  let previous = null;
  let tokenEventSequence = 0;
  let sameTimestampCounts = new Map();
  const pathDateMatch = /(?:^|[\\/])(\d{4})[\\/](\d{2})[\\/](\d{2})(?:[\\/]|$)/.exec(relativePath || '');
  const pathFallbackDay = pathDateMatch ? `${pathDateMatch[1]}-${pathDateMatch[2]}-${pathDateMatch[3]}` : null;
  let lastValidDay = pathFallbackDay;
  const seenLastUsage = new Set();
  const isZst = filePath.endsWith('.jsonl.zst');
  let input;
  if (isZst) {
    if (!HAS_ZSTD) return { status: 'invalid', records: [] };
    try {
      const rawBuf = fs.readFileSync(filePath);
      const decompressed = zlib.zstdDecompressSync(rawBuf);
      const slice = prefixBytes ? decompressed.subarray(0, prefixBytes) : decompressed;
      input = Readable.from([slice.toString('utf8')]);
    } catch (error) {
      return { status: error?.code === 'ENOENT' ? 'deleted' : 'invalid', records: [] };
    }
  } else {
    input = fs.createReadStream(filePath, { encoding: 'utf8', ...(prefixBytes ? { end: prefixBytes - 1 } : {}) });
  }
  const lines = createInterface({ input, crlfDelay: Infinity });
  let fragmented = '';
  let fragmentLines = 0;
  try {
    for await (const line of lines) {
      if (!line.trim() && !fragmented) continue;
      let event;
      const json = fragmented ? `${fragmented}\\n${line}` : line;
      if (fragmented && (fragmentLines >= 1000 || Buffer.byteLength(json) > 8 * 1024 * 1024)) {
        return { status: 'invalid', records: [] };
      }
      try {
        event = JSON.parse(json);
        // Only text envelopes may be repaired. Never repair numeric usage,
        // identity or turn boundaries, and never skip a malformed event.
        if (fragmented && !(event.type === 'response_item' || event.type === 'compacted'
          || (event.type === 'event_msg' && event.payload?.type !== 'token_count'))) {
          throw new SyntaxError('Invalid fragmented usage');
        }
      } catch (error) {
        const textEnvelope = /^\s*\{[^{}]*"type"\s*:\s*"(?:response_item|event_msg|compacted)"\s*[,}]/.test(json);
        if (textEnvelope && endsInsideJsonString(json) && Buffer.byteLength(json) <= 8 * 1024 * 1024
          && fragmentLines < 1000) {
          fragmented = json;
          fragmentLines++;
          continue;
        }
        console.warn(`Codex session ${hash(relativePath).slice(0, 16)}: ${error.name}`);
        return { status: 'invalid', records: [] };
      }
      fragmented = '';
      fragmentLines = 0;
      const eventDay = beijingDate(event.timestamp);
      if (eventDay) lastValidDay = eventDay;
      if (event.type === 'session_meta') {
        // session_id identifies the root shared by full-history forks. Metadata
        // is also appended on resume; it is not a counter or turn boundary.
        const nextSessionId = event.payload?.session_id || event.payload?.id || null;
        if (nextSessionId !== sessionId) {
          sessionId = nextSessionId;
          turnId = null;
          model = null;
          previous = null;
          tokenEventSequence = 0;
          sameTimestampCounts = new Map();
        }
        continue;
      }
      if (event.type === 'turn_context') {
        if (event.payload?.turn_id !== undefined) turnId = event.payload.turn_id || null;
        const nextModel = event.payload?.model || event.payload?.collaboration_mode?.settings?.model || null;
        if (nextModel) model = nextModel;
        continue;
      }
      const info = event.payload?.type === 'token_count' ? event.payload.info : null;
      const cumulativeUsage = info?.total_token_usage;
      const lastUsage = info?.last_token_usage;
      const rawUsage = cumulativeUsage || lastUsage;
      if (!sessionId || !rawUsage) continue;
      tokenEventSequence += 1;
      const tsStr = typeof event.timestamp === 'string' ? event.timestamp : '';
      let fallbackTurnId;
      if (tsStr) {
        const seenAtTs = (sameTimestampCounts.get(tsStr) || 0) + 1;
        sameTimestampCounts.set(tsStr, seenAtTs);
        fallbackTurnId = seenAtTs === 1 ? `fallback:${tsStr}` : `fallback:${tsStr}:${seenAtTs}`;
      } else {
        fallbackTurnId = `fallback:${tokenEventSequence}:`;
      }
      const recordTurnId = turnId || fallbackTurnId;
      const current = normalizeCodexUsage(rawUsage);
      const isLastUsage = !cumulativeUsage && Boolean(lastUsage);
      const fingerprintTurnId = turnId || `fallback:${typeof event.timestamp === 'string' ? event.timestamp : ''}`;
      const fingerprint = hash(`${sessionId}|${fingerprintTurnId}|${stableJson(rawUsage)}`);
      if (isLastUsage && seenLastUsage.has(fingerprint)) continue;
      if (isLastUsage) seenLastUsage.add(fingerprint);
      const delta = isLastUsage ? current : usageDelta(current, previous);
      if (!isLastUsage) previous = current;
      const day = eventDay || lastValidDay;
      // Server validDaily requires sum(record.daily) === record.total. Never add
      // a dateless delta to record totals without a valid calendar day bucket.
      if (!day) continue;
      const key = hash(`${sessionId}|${recordTurnId}`);
      if (!records.has(key)) records.set(key, makeRecord(sessionId, recordTurnId, model));
      const record = records.get(key);
      if (record.model === 'unknown' && model) record.model = normalizeCachedModelId(model);
      addCounters(record, delta);
      const tierName = delta.input_total > 272_000 ? 'long' : 'base';
      if (!record.daily[day]) record.daily[day] = emptyDailyUsage();
      addCounters(record.daily[day], delta);
      addTier(record.daily[day].pricing_tiers[tierName], delta);
      addTier(record.pricing_tiers[tierName], delta);
    }
    return fragmented ? { status: 'invalid', records: [] } : { status: 'ok', records: [...records.values()] };
  } catch (error) {
    return { status: error?.code === 'ENOENT' ? 'deleted' : 'unreadable', records: [] };
  } finally {
    lines.close();
    input.destroy();
  }
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function enumerateDays(startDay, endDay, maxDays = 365) {
  if (!startDay && !endDay) return [];
  if (!startDay) return [endDay];
  if (!endDay || startDay >= endDay) return [startDay];
  const start = Date.parse(`${startDay}T00:00:00.000Z`);
  const end = Date.parse(`${endDay}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [startDay];
  const span = Math.floor((end - start) / 86_400_000) + 1;
  if (span <= 1) return [startDay];
  const count = Math.min(span, maxDays);
  const startMs = span > maxDays ? end - (count - 1) * 86_400_000 : start;
  const days = [];
  for (let i = 0; i < count; i++) {
    days.push(new Date(startMs + i * 86_400_000).toISOString().slice(0, 10));
  }
  return days;
}

function distributeInt(total, buckets) {
  const base = Math.floor(total / buckets);
  const rem = total - base * buckets;
  const out = new Array(buckets);
  for (let i = 0; i < buckets; i++) out[i] = base + (i < rem ? 1 : 0);
  return out;
}

function isLegacyForkCliVersion(cliVersion) {
  const v = String(cliVersion || '').trim();
  return /^0\.(14\d|150)\./.test(v) || v === '0.159.0' || v === '0.160.0';
}

function findCodexStateDatabases(codexRoots) {
  const dbs = [];
  const seen = new Set();
  for (const root of codexRoots) {
    const dir = (path.basename(root).toLowerCase() === 'sessions' || path.basename(root).toLowerCase() === 'archived_sessions')
      ? path.dirname(root)
      : root;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    const candidates = entries
      .filter((e) => e.isFile() && /^state(?:_\d+)?\.sqlite$/i.test(e.name))
      .sort((a, b) => {
        const num = (name) => Number.parseInt(name.replace(/\D+/g, ''), 10) || 0;
        return num(b.name) - num(a.name);
      });
    for (const candidate of candidates) {
      const full = path.join(dir, candidate.name);
      const real = safeRealpath(full);
      const key = process.platform === 'win32' ? real.toLowerCase() : real;
      if (seen.has(key)) continue;
      seen.add(key);
      dbs.push(full);
    }
  }
  return dbs;
}

async function readCodexStateThreadRows(dbPath, nodeSqlite) {
  const buildSql = (columns, hasEdges) => {
    const selectCols = [
      't.id AS id',
      't.tokens_used AS tokens_used',
      't.created_at AS created_at',
      columns.has('updated_at') ? 't.updated_at AS updated_at' : 't.created_at AS updated_at',
      columns.has('model') ? 't.model AS model' : 'NULL AS model',
      columns.has('rollout_path') ? 't.rollout_path AS rollout_path' : 'NULL AS rollout_path',
      columns.has('cli_version') ? 't.cli_version AS cli_version' : 'NULL AS cli_version',
      columns.has('history_mode') ? 't.history_mode AS history_mode' : 'NULL AS history_mode',
      hasEdges ? 'CASE WHEN e.child_thread_id IS NOT NULL THEN 1 ELSE 0 END AS is_child' : '0 AS is_child',
      hasEdges ? 'COALESCE(p.tokens_used, 0) AS parent_tokens' : '0 AS parent_tokens',
    ];
    return hasEdges
      ? `SELECT ${selectCols.join(', ')}
         FROM threads t
         LEFT JOIN thread_spawn_edges e ON e.child_thread_id = t.id
         LEFT JOIN threads p ON p.id = e.parent_thread_id
         WHERE t.tokens_used > 0`
      : `SELECT ${selectCols.join(', ')} FROM threads t WHERE t.tokens_used > 0`;
  };

  if (nodeSqlite?.DatabaseSync) {
    let db;
    try {
      db = new nodeSqlite.DatabaseSync(dbPath, { readOnly: true });
      const columns = new Set(db.prepare('PRAGMA table_info(threads)').all().map((c) => String(c.name)));
      if (!columns.has('id') || !columns.has('tokens_used') || !columns.has('created_at')) {
        db.close();
        return [];
      }
      const hasEdges = Boolean(
        db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_spawn_edges'").get(),
      );
      const rows = db.prepare(buildSql(columns, hasEdges)).all();
      db.close();
      return rows;
    } catch {
      try { db?.close(); } catch {}
      return [];
    }
  }

  // Fallback for Node < 22.5 without node:sqlite: load via sql.js (WASM)
  let stat;
  try { stat = fs.statSync(dbPath); } catch { return []; }
  if (!stat.isFile() || stat.size > MAX_WASM_STATE_DB_BYTES) return [];
  const tmp = path.join(os.tmpdir(), `tsalon-codex-state-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
  try {
    fs.copyFileSync(dbPath, tmp);
  } catch {
    return [];
  }
  let wasmDb;
  try {
    const SQL = await getLedgerSqlJs();
    wasmDb = new SQL.Database(fs.readFileSync(tmp));
    const pragmaRes = wasmDb.exec('PRAGMA table_info(threads)');
    const nameIdx = pragmaRes?.[0]?.columns?.indexOf('name') ?? 1;
    const columns = new Set((pragmaRes?.[0]?.values || []).map((row) => String(row[nameIdx])));
    if (!columns.has('id') || !columns.has('tokens_used') || !columns.has('created_at')) {
      return [];
    }
    const edgeRes = wasmDb.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='thread_spawn_edges'");
    const hasEdges = Boolean(edgeRes?.[0]?.values?.length);
    const queryRes = wasmDb.exec(buildSql(columns, hasEdges));
    if (!queryRes?.[0]?.values?.length) return [];
    const { columns: cols, values } = queryRes[0];
    return values.map((vals) => {
      const obj = {};
      for (let i = 0; i < cols.length; i++) obj[cols[i]] = vals[i];
      return obj;
    });
  } catch {
    return [];
  } finally {
    try { wasmDb?.close(); } catch {}
    try { fs.unlinkSync(tmp); } catch {}
  }
}

async function recoverPrunedCodexFromSqlite(codexRoots, liveRecordsByKey, seenFiles, liveSummary) {
  const stateDbs = findCodexStateDatabases(codexRoots);
  if (!stateDbs.length) return { records: [], threads: 0, total: 0 };

  let nodeSqlite = null;
  try { nodeSqlite = await import('node:sqlite'); } catch { nodeSqlite = null; }

  const seenSessionKeys = new Set();
  for (const record of liveRecordsByKey.values()) {
    if (record?.session_key) seenSessionKeys.add(record.session_key);
  }

  let cacheReadRatio = 0.95;
  let outputRatio = 0.01;
  if (liveSummary && liveSummary.total >= 100_000) {
    cacheReadRatio = clamp(liveSummary.cache_read / liveSummary.total, 0.5, 0.985);
    outputRatio = clamp(liveSummary.output / liveSummary.total, 0.002, 0.15);
    if (cacheReadRatio + outputRatio > 0.995) cacheReadRatio = 0.995 - outputRatio;
  }

  const recoveredBySession = new Map();
  for (const dbPath of stateDbs) {
    const rows = await readCodexStateThreadRows(dbPath, nodeSqlite);
    for (const row of rows) {
        const threadId = typeof row.id === 'string' ? row.id.trim() : '';
        const tokensUsed = Math.floor(Number(row.tokens_used) || 0);
        if (!threadId || tokensUsed <= 0 || tokensUsed > 1e12) continue;

        const sessionKey = hash(threadId);
        // Never double-count a session that was already parsed from JSONL/.jsonl.zst
        if (seenSessionKeys.has(sessionKey)) continue;
        // Skip if its rollout file still exists and was already scanned on disk
        if (typeof row.rollout_path === 'string' && row.rollout_path) {
          const rpKey = process.platform === 'win32'
            ? safeRealpath(row.rollout_path).toLowerCase()
            : safeRealpath(row.rollout_path);
          if (seenFiles.has(rpKey)) continue;
        }
        // Protect against legacy Codex fork-copied children whose tokens_used
        // inherited the entire parent cumulative counter (causing 10x+ inflation).
        const isChild = Number(row.is_child) === 1;
        if (isChild) {
          if (row.history_mode === 'legacy') continue;
          if (!row.history_mode) {
            const parentTokens = Number(row.parent_tokens) || 0;
            if (isLegacyForkCliVersion(row.cli_version)
              || (parentTokens > 100_000_000 && tokensUsed > 50_000_000 && tokensUsed <= parentTokens * 1.15)) {
              continue;
            }
          }
        }

        const createdSec = Number(row.created_at) || 0;
        const updatedSec = Number(row.updated_at) || createdSec;
        const createdDay = createdSec > 0 ? beijingDate(createdSec * 1000) : null;
        const updatedDay = updatedSec > 0 ? beijingDate(updatedSec * 1000) : createdDay;
        const days = enumerateDays(createdDay, updatedDay);
        if (!days.length) continue;

        const prev = recoveredBySession.get(sessionKey);
        if (prev && prev.total >= tokensUsed) continue;

        const output = Math.min(tokensUsed, Math.round(tokensUsed * outputRatio));
        const cacheRead = Math.min(tokensUsed - output, Math.round(tokensUsed * cacheReadRatio));
        const netNewInput = Math.max(0, tokensUsed - output - cacheRead);
        const counters = derivedCounters({
          net_new_input: netNewInput,
          output,
          cache_read: cacheRead,
          cache_write: 0,
        });
        const netDist = distributeInt(counters.net_new_input, days.length);
        const cacheDist = distributeInt(counters.cache_read, days.length);
        const outDist = distributeInt(counters.output, days.length);
        const daily = {};
        for (let i = 0; i < days.length; i++) {
          const dayCounters = derivedCounters({
            net_new_input: netDist[i],
            output: outDist[i],
            cache_read: cacheDist[i],
            cache_write: 0,
          });
          if (dayCounters.total <= 0) continue;
          daily[days[i]] = {
            ...dayCounters,
            pricing_tiers: {
              base: {
                net_new_input: dayCounters.net_new_input,
                cache_read: dayCounters.cache_read,
                cache_write: 0,
                output: dayCounters.output,
              },
              long: emptyTier(),
            },
          };
        }
        if (!Object.keys(daily).length) continue;

        recoveredBySession.set(sessionKey, {
          turn_key: hash(`${threadId}|sqlite-fallback`),
          session_key: sessionKey,
          model: normalizeCachedModelId(row.model),
          ...counters,
          pricing_tiers: {
            base: {
              net_new_input: counters.net_new_input,
              cache_read: counters.cache_read,
              cache_write: 0,
              output: counters.output,
            },
            long: emptyTier(),
          },
          daily,
          source_kind: 'sqlite_fallback',
        });
    }
  }

  const records = [...recoveredBySession.values()];
  const total = records.reduce((sum, r) => sum + r.total, 0);
  return { records, threads: records.length, total };
}

function preferRecord(current, candidate) {
  if (!current || candidate.total > current.total) return candidate;
  const completeness = (record) => (record.model !== 'unknown' ? 1 : 0) + Object.keys(record.daily || {}).length;
  if (candidate.total === current.total && completeness(candidate) > completeness(current)) return candidate;
  return current;
}

export async function scanCodexLedger(home, options = {}) {
  const codexRoots = resolveCodexRoots(home, options);
  const discovery = findSessionFilesInRoots(codexRoots);
  const files = discovery.files;
  let authoritative = discovery.available;
  const cacheDir = path.join(home, '.tsalon');
  const cachePath = path.join(cacheDir, 'codex-session-cache-v5.json');
  let cachedFiles = {};
  let cacheVersion = 0;
  try {
    const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if ([6, 7, 8, 9, 10, 11].includes(cache?.version) && cache.files && typeof cache.files === 'object') {
      cacheVersion = cache.version;
      cachedFiles = cache.files;
    }
  } catch {}
  const nextCachedFiles = {};
  const recordsByKey = new Map();
  let cachedCount = 0;
  let parsedCount = 0;
  let skippedCount = 0;
  let staleCount = 0;
  let deletedCount = 0;
  let usableFileCount = 0;
  const primarySessionsDir = path.join(home, '.codex', 'sessions');
  for (let index = 0; index < files.length; index++) {
    const filePath = files[index];
    const relativePath = path.relative(primarySessionsDir, filePath);
    const sourceKey = hash(`codex-session-cache-v10|${safeRealpath(filePath)}`);
    const rawCached = cacheVersion >= 10 ? cachedFiles[sourceKey]
      : cacheVersion === 9 ? cachedFiles[hash(`codex-session-cache-v9|${relativePath}`)]
      : cacheVersion === 8 ? cachedFiles[hash(`codex-session-cache-v8|${relativePath}`)]
      : cacheVersion === 7 ? cachedFiles[hash(`codex-session-cache-v7|${relativePath}`)]
      : cachedFiles[relativePath];
    const cachedRecords = sanitizedCachedRecords(rawCached?.records);
    const hasUnknownModel = Boolean(cachedRecords?.some((record) => record.model === 'unknown'));
    const cached = cachedRecords ? {
      size: Number(rawCached?.size) || 0,
      mtimeMs: Number(rawCached?.mtimeMs) || 0,
      records: cachedRecords,
      // Reparse pre-v8 caches always, and reparse v8..v10 caches whose models were
      // previously collapsed to `unknown` so GPT-6 / Claude 5.6 / Gemini Helium recover.
      needsReparse: Boolean(
        cacheVersion < 8
        || (cacheVersion <= 10 && hasUnknownModel)
        || rawCached?.needsReparse
        || cachedCountersNeedRepair(rawCached?.records),
      ),
    } : null;
    let stat;
    try { stat = fs.statSync(filePath); } catch (error) {
      skippedCount++;
      if (error?.code === 'ENOENT') {
        deletedCount++;
      } else if (cached) {
        if (cached.needsReparse) authoritative = false;
        staleCount++;
        usableFileCount++;
        nextCachedFiles[sourceKey] = cached;
        for (const record of cached.records) {
          recordsByKey.set(record.turn_key, preferRecord(recordsByKey.get(record.turn_key), record));
        }
      }
      options.onProgress?.({ current: index + 1, total: files.length });
      continue;
    }
    const cacheHit = !cached?.needsReparse && cached?.size === stat.size && cached?.mtimeMs === stat.mtimeMs;
    const parsed = cacheHit ? null : await parseSessionFile(filePath, relativePath);
    let records = cacheHit ? cached.records : parsed.records;
    if (cacheHit) {
      cachedCount++;
      nextCachedFiles[sourceKey] = cached;
    } else if (parsed.status === 'ok') {
      parsedCount++;
      nextCachedFiles[sourceKey] = { size: stat.size, mtimeMs: stat.mtimeMs, records };
    } else if (parsed.status === 'deleted') {
      skippedCount++;
      deletedCount++;
      records = [];
    } else {
      skippedCount++;
      if (cached) {
        // A previous parser's totals are not a safe fallback. If an append was
        // interrupted, reparse its known complete prefix using the new rules.
        const prefix = cached.needsReparse && cached.size > 0 && cached.size < stat.size
          ? await parseSessionFile(filePath, relativePath, cached.size) : null;
        if (prefix?.status === 'ok') {
          records = prefix.records;
          nextCachedFiles[sourceKey] = { ...cached, records, needsReparse: false };
        } else {
          records = cached.records;
          nextCachedFiles[sourceKey] = cached;
          if (cached.needsReparse) authoritative = false;
        }
        staleCount++;
      } else {
        records = [];
      }
    }
    if (cacheHit || records.length > 0 || nextCachedFiles[sourceKey]) usableFileCount++;
    for (const record of records) {
      recordsByKey.set(record.turn_key, preferRecord(recordsByKey.get(record.turn_key), record));
    }
    options.onProgress?.({ current: index + 1, total: files.length });
  }
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    const temporary = `${cachePath}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ version: 11, files: nextCachedFiles }));
    fs.renameSync(temporary, cachePath);
  } catch {}
  const existingFileCount = Math.max(0, files.length - deletedCount);
  authoritative &&= existingFileCount === 0 || usableFileCount > 0;

  const liveSummary = emptyCounters();
  for (const record of recordsByKey.values()) addCounters(liveSummary, record);

  // Recover pruned historical threads from Codex's local state_*.sqlite when
  // their rollout JSONL files have been deleted/archived from disk.
  const sqliteRecovered = options.skipSqliteRecovery
    ? { records: [], threads: 0, total: 0 }
    : await recoverPrunedCodexFromSqlite(codexRoots, recordsByKey, discovery.seenFiles, liveSummary);
  if (sqliteRecovered.records.length > 0 && (authoritative || existingFileCount === 0)) {
    authoritative = true;
    for (const record of sqliteRecovered.records) {
      if (!recordsByKey.has(record.turn_key)) recordsByKey.set(record.turn_key, record);
    }
  }

  const records = (authoritative ? [...recordsByKey.values()] : [])
    .filter((record) => Number.isFinite(record.total) && record.total > 0)
    .sort((a, b) => a.turn_key.localeCompare(b.turn_key));
  const summary = emptyCounters();
  for (const record of records) addCounters(summary, record);
  return {
    records,
    summary,
    authoritative,
    available: authoritative,
    hasNativeSessions: authoritative,
    sqliteRecovered: { threads: sqliteRecovered.threads, total: sqliteRecovered.total },
    files: {
      total: files.length,
      cached: cachedCount,
      parsed: parsedCount,
      skipped: skippedCount,
      stale: staleCount,
      deleted: deletedCount,
    },
  };
}
