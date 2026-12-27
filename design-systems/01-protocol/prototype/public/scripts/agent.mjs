// T Salon Token Agent — Node.js rewrite of agent.py
// Detects local AI-tool token usage and uploads to the leaderboard.
// Self-contained except for sql.js (sql-wasm.js + sql-wasm.wasm), which are
// expected to live next to this file (downloaded by token-agent.sh/.ps1).

import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { createHash, randomUUID } from 'crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { discoverExtraToolRoots, isTempDirectoryPath, sendUploadPayload, normalizeCodexUsage, normalizeCachedModelId, readOfficialCodexAudit, readTsalonConfig, resolveCodexRoots, scanCodexLedger } from './codex-ledger.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AGENT_VERSION = 13;
const MAX_WASM_DB_BYTES = 256 * 1024 * 1024;
const SCHEDULED_COOLDOWN_SECONDS = 6 * 3600;

function hasInstalledScheduler(home = os.homedir()) {
  const tsalonDir = path.join(home, '.tsalon');
  for (const marker of ['schedule-v1', 'schedule-v2', 'schedule-v3', 'schedule-v4', 'schedule-v5', 'run-agent.sh', 'run-agent-hidden.vbs']) {
    if (fileExists(path.join(tsalonDir, marker))) return true;
  }
  if (fileExists(path.join(home, 'Library', 'LaunchAgents', 'tech.tsalon.token-agent.plist'))) return true;
  return false;
}

function needsScheduleUpgrade(result, home = os.homedir()) {
  const version = Number(result?.required_schedule_version) || 0;
  if (version < 1) return false;
  // Never silently install a background scheduler on one-shot runs; only
  // upgrade machines that already have an installed background scheduler.
  if (!hasInstalledScheduler(home)) return false;
  try {
    return fs.readFileSync(path.join(home, '.tsalon', `schedule-v${version}`), 'utf8').trim() !== String(version);
  } catch {
    return true;
  }
}

function readSyncState(home) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(home, '.tsalon', 'sync-state.json'), 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeSyncState(home, state, nextAllowedEpochSec = 0) {
  const dir = path.join(home, '.tsalon');
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'sync-state.json'), JSON.stringify(state), { mode: 0o600 });
    if (nextAllowedEpochSec > 0) {
      fs.writeFileSync(path.join(dir, 'next-sync-after'), `${Math.floor(nextAllowedEpochSec)}\n`, { mode: 0o600 });
    }
  } catch {}
}

function normalizeHostKey(host) {
  return String(host || 'https://www.tsalon.tech').trim().replace(/\/+$/, '').toLowerCase();
}

function readSavedCredential(home, host) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(home, '.tsalon', 'credentials.json'), 'utf8'));
    const entry = raw?.profiles?.[normalizeHostKey(host)];
    if (entry && typeof entry.uploadToken === 'string' && entry.uploadToken.trim()) {
      return entry;
    }
  } catch {}
  return null;
}

function writeSavedCredential(home, host, cred) {
  const dir = path.join(home, '.tsalon');
  const credPath = path.join(dir, 'credentials.json');
  let store = { version: 1, profiles: {} };
  try {
    const existing = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    if (existing && typeof existing.profiles === 'object' && existing.profiles) {
      store = { version: 1, profiles: { ...existing.profiles } };
    }
  } catch {}
  store.profiles[normalizeHostKey(host)] = {
    userId: String(cred.userId || ''),
    name: String(cred.name || ''),
    uploadToken: String(cred.uploadToken || ''),
    savedAt: new Date().toISOString(),
  };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(credPath, JSON.stringify(store, null, 2), { mode: 0o600 });
}

async function resolveOrCreateGuestCredential({ home = os.homedir(), host, name = '', forceNew = false, fetcher = globalThis.fetch } = {}) {
  const existing = !forceNew ? readSavedCredential(home, host) : null;
  if (existing) {
    return { ...existing, reused: true };
  }
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Nickname is required for first-time --join (pass --name="YourName").');
  }
  const url = `${host.replace(/\/+$/, '')}/api/rank/guest/`;
  const res = await fetcher(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: cleanName }),
  });
  let body = null;
  try { body = await res.json(); } catch {}
  if (!res.ok || !body?.success || !body?.uploadToken) {
    throw new Error(body?.message || `Guest registration failed (HTTP ${res.status})`);
  }
  const cred = {
    userId: String(body.userId),
    name: String(body.name || cleanName),
    uploadToken: String(body.uploadToken),
  };
  writeSavedCredential(home, host, cred);
  return { ...cred, reused: false };
}

function computeContentFingerprint(payload) {
  // Hash actual token data + full Codex ledger record content (including counters,
  // models, and daily buckets — never turn_key-only manifest_hash).
  const body = {
    agent_version: payload.agent_version,
    data: payload.data,
    codex_records: payload.codex_ledger?.records || null,
  };
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

async function queueScheduleUpgrade(result, { home = os.homedir(), host, token } = {}) {
  if (!needsScheduleUpgrade(result, home)) return false;
  const version = Number(result.required_schedule_version);
  const windows = process.platform === 'win32';
  const scriptName = windows ? 'token-agent.ps1' : 'token-agent.sh';
  const response = await fetch(`${host.replace(/\/$/, '')}/scripts/${scriptName}?v=9`, {
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!response.ok) throw new Error(`scheduler installer download failed (${response.status})`);

  const tsalonDir = path.join(home, '.tsalon');
  fs.mkdirSync(tsalonDir, { recursive: true, mode: 0o700 });
  const installerPath = path.join(tsalonDir, `schedule-upgrade-v${version}.${windows ? 'ps1' : 'sh'}`);
  fs.writeFileSync(installerPath, await response.text(), { mode: 0o700 });

  let child;
  if (windows) {
    const psQuote = (value) => `'${String(value).replaceAll("'", "''")}'`;
    const command = `Start-Sleep -Seconds 10; & ${psQuote(installerPath)} -token ${psQuote(token)} -host_url ${psQuote(host)} -scheduledRun`;
    const encoded = Buffer.from(command, 'utf16le').toString('base64');
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      detached: true,
      stdio: 'ignore',
    });
  } else {
    child = spawn('/bin/bash', [
      '-c',
      'sleep 10; exec /bin/bash "$1" --token="$2" --host="$3" --scheduled-run',
      'tsalon-schedule-upgrade',
      installerPath,
      token,
      host,
    ], { detached: true, stdio: 'ignore' });
  }
  child.unref();
  return true;
}

// ---------------------------------------------------------------------------
// SQLite via sql.js (WASM). Lazily initialized, wasm located next to this file.
// ---------------------------------------------------------------------------
let _SQL = null;
async function getSQL() {
  if (_SQL) return _SQL;
  const localRequire = createRequire(import.meta.url);
  const initSqlJs = localRequire('./sql-wasm.cjs');
  _SQL = await initSqlJs({
    locateFile: (f) => path.join(__dirname, f),
  });
  return _SQL;
}

// Node's built-in sqlite (Node >= 22.5) handles WAL-mode databases natively,
// so it reads workbuddy.db / Cursor / CodexManager correctly without any wasm
// download. We use it as the primary engine and fall back to sql.js (WASM)
// only when node:sqlite is unavailable (older Node).
let _nodeSqlite = null;
let _triedNodeSqlite = false;
async function getNodeSqlite() {
  if (_triedNodeSqlite) return _nodeSqlite;
  _triedNodeSqlite = true;
  try {
    _nodeSqlite = await import('node:sqlite');
  } catch {
    _nodeSqlite = null;
  }
  return _nodeSqlite;
}

// Normalize a node:sqlite row (object) or sql.js row (array) to an array,
// preserving column order so the rest of the code can use row[0], row[1]...
function toRowArray(r) {
  return Array.isArray(r) ? r : Object.values(r);
}

// Run a query against a SQLite file.
async function queryRows(dbPath, query) {
  if (!fileExists(dbPath)) return [];

  // Primary: Node built-in sqlite (WAL-safe, no wasm).
  const ns = await getNodeSqlite();
  if (ns && ns.DatabaseSync) {
    let db;
    try {
      db = new ns.DatabaseSync(dbPath, { readOnly: true });
    } catch {
      // Failed to open DB via node:sqlite; fall through to sql.js
      db = null;
    }
    if (db) {
      try {
        const stmt = db.prepare(query);
        const out = stmt.all().map(toRowArray);
        db.close();
        return out;
      } catch {
        // DB opened validly, so a SQL error (e.g. missing table on an unrelated
        // multi-GB sqlite file like thread_history_1.sqlite) must NOT trigger
        // copying the entire file to os.tmpdir() for sql.js!
        try { db.close(); } catch {}
        return [];
      }
    }
  }

  // Fallback: sql.js (WASM). Reads a copy of the main db file; for WAL-mode
  // databases this may miss data held in the -wal file.
  try {
    if (fs.statSync(dbPath).size > MAX_WASM_DB_BYTES) return [];
  } catch {
    return [];
  }
  const tmp = path.join(os.tmpdir(), `tsalon-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    fs.copyFileSync(dbPath, tmp);
  } catch (e) {
    return [];
  }
  let rows = [];
  try {
    const SQL = await getSQL();
    const db = new SQL.Database(fs.readFileSync(tmp));
    const res = db.exec(query);
    if (res && res[0] && res[0].values) rows = res[0].values;
    db.close();
  } catch (e) {
    // ignore — tool not present / not a valid db
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) {}
  }
  return rows;
}

// ---------------------------------------------------------------------------
// fs helpers
// ---------------------------------------------------------------------------
function fileExists(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}
function dirExists(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}
function walk(dir, cb) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    try {
      if (e.isDirectory()) walk(full, cb);
      else if (e.isFile()) cb(full);
    } catch { /* symlink loop etc. */ }
  }
}

// ---------------------------------------------------------------------------
// device id
// ---------------------------------------------------------------------------
function getOrCreateDeviceId(home) {
  const configDir = path.join(home, '.tsalon');
  try { fs.mkdirSync(configDir, { recursive: true }); } catch {}
  const deviceIdPath = path.join(configDir, 'device_id');
  if (fileExists(deviceIdPath)) {
    try {
      const did = fs.readFileSync(deviceIdPath, 'utf8').trim();
      if (did) return did;
    } catch {}
  }
  // Generate a collision-free persistent random ID per installation so two
  // distinct machines sharing default hostnames (e.g. MacBook-Pro.local or
  // cloud VMs) never overwrite each other's device data or share upload quota.
  const newId = `dev_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  try { fs.writeFileSync(deviceIdPath, newId); } catch {}
  return newId;
}

function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function buildDedupMetadata(idHashes) {
  const sorted = [...new Set(idHashes)].sort();
  if (!sorted.length) return null;
  return {
    signature: sha256Hex(sorted.join('\n')),
    minhash: sorted.slice(0, 64).map((h) => h.slice(0, 12)),
  };
}

function buildDaySignature(idHashes) {
  const sorted = [...new Set(idHashes)].sort();
  if (!sorted.length) return undefined;
  return sha256Hex(sorted.join('\n'));
}

function splitEnvPathList(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw.split(path.delimiter).map((part) => part.trim()).filter(Boolean);
}

function safeRealpath(target) {
  try { return fs.realpathSync(target); } catch { return path.resolve(target); }
}

function scopedEnvDir(envVal, home) {
  if (!envVal || typeof envVal !== 'string') return '';
  if (isTempDirectoryPath(home) && !isTempDirectoryPath(envVal)) return '';
  return envVal;
}

function uniqueResolvedDirs(candidates) {
  const seen = new Set();
  const out = [];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const resolved = path.resolve(raw.trim());
    const real = safeRealpath(resolved);
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(resolved);
  }
  return out;
}

// ---------------------------------------------------------------------------
// token formatting
// ---------------------------------------------------------------------------
function formatTokens(total, inp = 0, out = 0, cacheRead = 0, cacheWrite = 0) {
  if (inp === 0 && out === 0 && total > 0) {
    inp = Math.floor(total * 0.9);
    out = Math.floor(total * 0.1);
  }
  return {
    total: Math.floor(total),
    in: Math.floor(inp),
    out: Math.floor(out),
    cache_read: Math.floor(cacheRead),
    cache_write: Math.floor(cacheWrite),
  };
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isSqliteBusyError(err) {
  return /SQLITE_BUSY|SQLITE_LOCKED|database is locked|database table is locked|EBUSY/i.test(
    String(err?.message || err?.errstr || err || ''),
  );
}

// Convert numeric epoch (seconds or ms) or ISO date string into a Beijing
// (UTC+8) calendar date string (YYYY-MM-DD), or null if invalid/out-of-range.
function extractDateFromValue(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    let ms = value;
    if (ms > 1_500_000_000 && ms < 2_600_000_000) ms *= 1000;
    if (ms < 1_500_000_000_000 || ms > 2_600_000_000_000) return null;
    return beijingDateStr(new Date(ms).toISOString());
  }
  const str = String(value).trim();
  if (!str) return null;
  if (/^\d{10,13}$/.test(str)) {
    return extractDateFromValue(Number(str));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  return beijingDateStr(str);
}

// Bucket an ISO timestamp into a Beijing (UTC+8) calendar date string.
// Claude Code session jsonl timestamps are ISO with an offset; converting to
// UTC+8 keeps daily buckets consistent with the server's beijingDateString.
function beijingDateStr(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const beijing = new Date(d.getTime() + 8 * 3600 * 1000);
  return beijing.toISOString().slice(0, 10);
}

function usageStats(raw = {}) {
  const inp = Number.parseInt(raw.input_tokens) || 0;
  const out = Number.parseInt(raw.output_tokens) || 0;
  const cacheRead = Number.parseInt(raw.cached_input_tokens || raw.cache_read_input_tokens) || 0;
  const cacheWrite = Number.parseInt(raw.cache_write_input_tokens) || 0;
  const rawTotal = Number.parseInt(raw.total_tokens) || (inp + out);
  // Codex's local total_tokens includes cached context re-read on every turn.
  // The official Codex dashboard reports usage without those cache reads, so
  // use that effective figure for rankings while retaining raw_total for cost
  // and cache-hit-rate calculations.
  const total = Math.max(0, rawTotal - cacheRead);
  return { total, raw_total: rawTotal, in: inp, out, cache_read: cacheRead, cache_write: cacheWrite };
}

const TOKEN_COUNTER_KEYS = ['total', 'raw_total', 'in', 'out', 'cache_read', 'cache_write'];

function usageDelta(current, previous) {
  if (!previous || current.raw_total < previous.raw_total) return current;
  const delta = {};
  for (const key of TOKEN_COUNTER_KEYS) {
    delta[key] = Math.max(0, current[key] - previous[key]);
  }
  return delta;
}

// Merge at date -> tool -> counters depth. Object.assign at the date level
// caused Claude history to replace Codex history whenever both used the same day.
function mergeHistory(target, source) {
  for (const [date, tools] of Object.entries(source || {})) {
    if (!target[date]) target[date] = {};
    for (const [tool, raw] of Object.entries(tools || {})) {
      if (!target[date][tool]) {
        target[date][tool] = { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
      }
      const dst = target[date][tool];
      for (const key of TOKEN_COUNTER_KEYS) {
        dst[key] += Number(raw?.[key]) || 0;
      }
      if (raw?.model && (!dst.model || dst.model === 'unknown')) {
        dst.model = raw.model;
      }
      if (raw?.day_signature && !dst.day_signature) {
        dst.day_signature = raw.day_signature;
      }
      if (raw?.models && typeof raw.models === 'object' && !Array.isArray(raw.models)) {
        if (!dst.models) dst.models = {};
        for (const [mKey, mVal] of Object.entries(raw.models)) {
          if (!mVal || typeof mVal !== 'object') continue;
          if (!dst.models[mKey]) {
            dst.models[mKey] = { total: 0, raw_total: 0, norm: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
          }
          for (const key of TOKEN_COUNTER_KEYS) {
            dst.models[mKey][key] += Number(mVal[key]) || 0;
          }
          dst.models[mKey].norm += Number(mVal.norm) || Math.max(0, (Number(mVal.total) || 0) - (Number(mVal.cache_read) || 0) - (Number(mVal.cache_write) || 0));
        }
      }
    }
  }
  return target;
}

function addCounters(target, stats) {
  for (const key of TOKEN_COUNTER_KEYS) {
    target[key] += Number(stats?.[key]) || 0;
  }
}

async function readCodexSessionFile(filePath, fallbackDate, onProgress = null) {
  let previousStats = null;
  const history = {};
  try {
    const input = fs.createReadStream(filePath, { encoding: 'utf8' });
    const lines = readline.createInterface({ input, crlfDelay: Infinity });
    let lastProgressAt = Date.now();
    for await (const line of lines) {
      if (onProgress && Date.now() - lastProgressAt >= 3_000) {
        onProgress(input.bytesRead || 0);
        lastProgressAt = Date.now();
      }
      if (!line.includes('token_count')) continue;
      try {
        const event = JSON.parse(line);
        const payload = event.payload || {};
        const rawUsage = payload.type === 'token_count'
          ? payload.info?.total_token_usage
          : null;
        if (!rawUsage) continue;
        const currentStats = usageStats(rawUsage);
        const delta = usageDelta(currentStats, previousStats);
        const date = beijingDateStr(event.timestamp) || fallbackDate;
        if (date && delta.raw_total > 0) {
          if (!history[date]) {
            history[date] = { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
          }
          addCounters(history[date], delta);
        }
        previousStats = currentStats;
      } catch {}
    }
  } catch {}

  // Summing timestamped deltas also handles a rare cumulative-counter reset and
  // guarantees that lifetime and daily history reconcile exactly.
  const lifetime = { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
  for (const stats of Object.values(history)) addCounters(lifetime, stats);
  return { lifetime, history };
}

// ---------------------------------------------------------------------------
// directory-size estimate (cherry / kimi / generic extensions / agent logs)
// ---------------------------------------------------------------------------
function estimateTokensFromDirs(dirs, exts) {
  let totalBytes = 0;
  const startedAt = Date.now();
  const maxFiles = 50_000;
  const maxMillis = 8_000;
  let visitedFiles = 0;
  let truncated = false;
  const skipDirs = new Set(['node_modules', '.git', 'cache', 'cacheddata', 'gpucache', 'code cache']);

  for (const d of dirs) {
    if (!dirExists(d)) continue;
    const pending = [d];
    while (pending.length) {
      if (visitedFiles >= maxFiles || Date.now() - startedAt >= maxMillis) {
        truncated = true;
        break;
      }
      const current = pending.pop();
      let entries = [];
      try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!skipDirs.has(entry.name.toLowerCase())) pending.push(path.join(current, entry.name));
          continue;
        }
        if (!entry.isFile()) continue;
        visitedFiles++;
        const file = path.join(current, entry.name);
        if (exts.some((ext) => file.toLowerCase().endsWith(ext))) {
          try { totalBytes += fs.statSync(file).size; } catch {}
        }
        if (visitedFiles >= maxFiles || Date.now() - startedAt >= maxMillis) break;
      }
    }
    if (truncated) break;
  }
  if (truncated) console.log(`  Generic scan bounded after ${visitedFiles.toLocaleString()} files.`);
  return Math.floor(totalBytes / 3);
}

// ---------------------------------------------------------------------------
// Cursor (SQLite state.vscdb — both legacy ItemTable & Cursor 0.45+ cursorDiskKV)
// ---------------------------------------------------------------------------
function resolveCursorDbPaths(home, options = {}) {
  const config = readTsalonConfig(home);
  const appData = scopedEnvDir(process.env.APPDATA, home);
  const candidates = [
    path.join(home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb'),
    path.join(home, '.config', 'Cursor', 'User', 'globalStorage', 'state.vscdb'),
    ...(appData ? [path.join(appData, 'Cursor', 'User', 'globalStorage', 'state.vscdb')] : []),
  ];
  const extraDirs = [
    ...splitEnvPathList(process.env.TSALON_CURSOR_DIRS),
    ...(Array.isArray(config.cursorDirs) ? config.cursorDirs : []),
    ...discoverExtraToolRoots(home, [path.join('.config', 'Cursor'), 'Cursor'], options),
  ];
  for (const dir of extraDirs) {
    if (!dir) continue;
    const resolved = path.resolve(dir);
    if (resolved.toLowerCase().endsWith('.vscdb')) {
      candidates.push(resolved);
    } else {
      candidates.push(
        path.join(resolved, 'state.vscdb'),
        path.join(resolved, 'globalStorage', 'state.vscdb'),
        path.join(resolved, 'User', 'globalStorage', 'state.vscdb'),
      );
    }
  }
  const seen = new Set();
  const out = [];
  for (const p of candidates) {
    if (!p || !fileExists(p)) continue;
    const real = safeRealpath(p);
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

const CURSOR_TS_REGEX = /"(?:lastUpdatedAt|createdAt|clientStartTime|timestamp|updatedAt|lastSendTime)"\s*:\s*(?:(\d{10,13})|"([^"]{10,40})")/;

function extractCursorRowDay(valStr) {
  if (!valStr || valStr.length < 12) return null;
  const match = CURSOR_TS_REGEX.exec(valStr);
  if (!match) return null;
  return extractDateFromValue(match[1] ? Number(match[1]) : match[2]);
}

async function getCursorTokens(home, options = {}) {
  const dbPaths = resolveCursorDbPaths(home, options);
  let tokens = 0;
  let datedTokensTotal = 0;
  const dayBytes = Object.create(null); // YYYY-MM-DD -> chars
  const ns = await getNodeSqlite();

  for (const p of dbPaths) {
    let usedNative = false;
    if (ns && ns.DatabaseSync) {
      let db;
      try {
        db = new ns.DatabaseSync(p, { readOnly: true });
        try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
        usedNative = true;

        try {
          const itemStmt = db.prepare("SELECT value FROM ItemTable WHERE key LIKE '%chat%' OR key LIKE '%history%'");
          for (const row of itemStmt.iterate()) {
            if (row?.value) tokens += Math.floor(String(row.value).length / 3);
          }
        } catch {}

        // Cursor 0.45+ stores chat & composer messages in cursorDiskKV under
        // `bubbleId:<compId>:<bubbleId>` and `composerData:<compId>`. Stream
        // via .iterate() to keep memory O(1) while extracting per-day dates.
        try {
          const hasKv = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cursorDiskKV' LIMIT 1").get();
          if (hasKv) {
            const composerDayMap = new Map();
            const pendingCompBytes = new Map();
            let kvBytes = 0;
            const kvStmt = db.prepare("SELECT key, value FROM cursorDiskKV WHERE key LIKE 'bubbleId:%' OR key LIKE 'composerData:%'");
            for (const row of kvStmt.iterate()) {
              const rawKey = typeof row?.key === 'string' ? row.key : '';
              const valStr = row?.value === null || row?.value === undefined
                ? ''
                : (Buffer.isBuffer(row.value) ? row.value.toString('utf8') : String(row.value));
              if (!valStr) continue;
              const len = valStr.length;
              kvBytes += len;
              const day = extractCursorRowDay(valStr);
              if (rawKey.startsWith('composerData:')) {
                const compId = rawKey.slice('composerData:'.length);
                if (day) {
                  composerDayMap.set(compId, day);
                  dayBytes[day] = (dayBytes[day] || 0) + len;
                }
              } else if (rawKey.startsWith('bubbleId:')) {
                const rest = rawKey.slice('bubbleId:'.length);
                const colon = rest.indexOf(':');
                const compId = colon >= 0 ? rest.slice(0, colon) : rest;
                if (day) {
                  dayBytes[day] = (dayBytes[day] || 0) + len;
                  if (compId && !composerDayMap.has(compId)) composerDayMap.set(compId, day);
                } else if (compId) {
                  pendingCompBytes.set(compId, (pendingCompBytes.get(compId) || 0) + len);
                }
              }
            }
            for (const [compId, pendingLen] of pendingCompBytes.entries()) {
              const fallbackDay = composerDayMap.get(compId);
              if (fallbackDay) {
                dayBytes[fallbackDay] = (dayBytes[fallbackDay] || 0) + pendingLen;
              }
            }
            if (kvBytes > 0) tokens += Math.floor(kvBytes / 3);
          }
        } catch {}
      } catch {
        usedNative = false;
      } finally {
        try { db?.close(); } catch {}
      }
    }

    if (!usedNative) {
      try {
        const rows = await queryRows(p, "SELECT value FROM ItemTable WHERE key LIKE '%chat%' OR key LIKE '%history%'");
        for (const row of rows) {
          if (row[0]) tokens += Math.floor(String(row[0]).length / 3);
        }
      } catch {}
      try {
        const kvRows = await queryRows(
          p,
          "SELECT COALESCE(SUM(LENGTH(value)), 0) FROM cursorDiskKV WHERE key LIKE 'bubbleId:%' OR key LIKE 'composerData:%'",
        );
        const kvBytes = Number(kvRows?.[0]?.[0]) || 0;
        if (kvBytes > 0) tokens += Math.floor(kvBytes / 3);
      } catch {}
    }
  }

  const history = {};
  for (const [day, chars] of Object.entries(dayBytes)) {
    const dayTokens = Math.floor(chars / 3);
    if (dayTokens <= 0) continue;
    datedTokensTotal += dayTokens;
    history[day] = { cursor: formatTokens(dayTokens) };
  }
  const result = formatTokens(tokens);
  Object.defineProperty(result, '_history', { value: history, enumerable: false });
  Object.defineProperty(result, '_historyComplete', {
    value: tokens > 0 && datedTokensTotal > 0 && Math.abs(datedTokensTotal - tokens) <= Object.keys(history).length + 1,
    enumerable: false,
  });
  return result;
}

// ---------------------------------------------------------------------------
// Codex / CodexManager / OpenCodex (jsonl + SQLite)
// ---------------------------------------------------------------------------
async function getCodexTokens(home) {
  const tokens = {
    codex: { input_total: 0, net_new_input: 0, output: 0, cache_read: 0, cache_write: 0, total: 0, norm: 0 },
    codex_proxy: { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 },
    history: {},
  };

  function addHistory(dateStr, toolKey, stats) {
    if (!dateStr) return;
    if (!tokens.history[dateStr]) tokens.history[dateStr] = {};
    if (!tokens.history[dateStr][toolKey]) {
      tokens.history[dateStr][toolKey] = { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
    }
    const t = tokens.history[dateStr][toolKey];
    for (const k of Object.keys(stats)) t[k] += stats[k];
  }

  // 1. Native Codex JSONL is authoritative and retains anonymous per-turn data
  // for the v5 full-sync ledger. History stays in the old shape for compatibility.
  const ledger = await scanCodexLedger(home);
  if (!ledger.authoritative && ledger.files.stale > 0) {
    throw new Error('Codex cache migration is incomplete; original records were preserved and no upload was attempted.');
  }
  tokens.codex = ledger.summary;
  tokens.ledger = {
    version: 5,
    full_sync: true,
    authoritative: ledger.authoritative,
    records: ledger.records,
    sqliteRecovered: ledger.sqliteRecovered,
  };
  if (ledger.sqliteRecovered?.threads > 0) {
    console.log(`  ↺ Recovered ${ledger.sqliteRecovered.threads.toLocaleString()} pruned Codex threads (${ledger.sqliteRecovered.total.toLocaleString()} tokens) from state_*.sqlite.`);
  }
  for (const record of ledger.records) {
    for (const [date, usage] of Object.entries(record.daily)) {
      addHistory(date, 'codex', {
        total: usage.total,
        raw_total: usage.total,
        in: usage.input_total,
        out: usage.output,
        cache_read: usage.cache_read,
        cache_write: usage.cache_write,
      });
    }
  }

  // 2. ~/.opencodex/usage.jsonl
  const ocPaths = [
    path.join(home, '.opencodex', 'usage.jsonl'),
    path.join(home, '.config', 'opencodex', 'usage.jsonl'),
  ];
  for (const ocp of ocPaths) {
    if (!fileExists(ocp)) continue;
    try {
      const content = fs.readFileSync(ocp, 'utf8');
      for (const line of content.split('\n')) {
        if (!line.trim()) continue;
        try {
          const d = JSON.parse(line);
          const ts = d.timestamp;
          let dtStr = null;
          if (ts) {
            let t = ts;
            if (t > 1e11) t /= 1000;
            dtStr = beijingDateStr(new Date(t * 1000).toISOString());
          }
          const u = d.usage || {};
          const inp = parseInt(u.inputTokens) || 0;
          const out = parseInt((u.outputTokens || 0) + (u.reasoningOutputTokens || 0)) || 0;
          const cr = parseInt(u.cachedInputTokens || u.cacheReadInputTokens) || 0;
          const cw = parseInt(u.cacheCreationInputTokens) || 0;
          const rawTotal = parseInt(u.totalTokens) || (inp + out);
          if (rawTotal > 0) {
            const s = { total: rawTotal, raw_total: rawTotal, in: Math.max(0, rawTotal - out), out, cache_read: cr, cache_write: cw };
            for (const k of Object.keys(s)) tokens.codex_proxy[k] += s[k];
            addHistory(dtStr, 'codex_proxy', s);
          }
        } catch {}
      }
    } catch {}
  }

  // 3. CodexManager / state.sqlite (run always so dual users get both sources)
  const dbPaths = [
    path.join(home, 'Library', 'Application Support', 'com.codexmanager.desktop', 'codexmanager.db'),
    path.join(home, '.config', 'codexmanager', 'codexmanager.db'),
    path.join(process.env.APPDATA || '', 'CodexManager', 'codexmanager.db'),
    path.join(process.env.LOCALAPPDATA || '', 'CodexManager', 'codexmanager.db'),
  ];
  for (const d of [...resolveCodexRoots(home), path.join(home, '.opencodex')]) {
    if (dirExists(d)) {
      try {
        for (const f of fs.readdirSync(d)) {
          // Skip native Codex internal SQLite stores (e.g. multi-GB thread_history_*.sqlite)
          if (!f.endsWith('.sqlite') || /^(?:thread_history|turn_metadata|logs|state_\d+)/i.test(f)) continue;
          dbPaths.push(path.join(d, f));
        }
      } catch {}
    }
  }
  for (const p of dbPaths) {
    if (!p || !fileExists(p)) continue;
    try {
      const rows = await queryRows(
        p,
        'SELECT actual_source_kind, created_at, SUM(total_tokens), SUM(input_tokens), SUM(output_tokens), SUM(cached_input_tokens), SUM(reasoning_output_tokens) FROM request_token_stats GROUP BY 1, 2'
      );
      for (const row of rows) {
        const source = row[0];
        let dt = null;
        const rawDt = row[1];
        if (typeof rawDt === 'number') {
          let t = rawDt;
          if (t > 1e11) t /= 1000;
          dt = beijingDateStr(new Date(t * 1000).toISOString());
        } else if (rawDt) {
          dt = beijingDateStr(String(rawDt)) || String(rawDt).slice(0, 10);
        }
        const rawTotal = parseInt(row[2]) || 0;
        const inp = parseInt(row[3]) || 0;
        const out = parseInt(row[4]) || 0;
        const cache = parseInt(row[5]) || 0;
        // cached_input_tokens and reasoning_output_tokens are breakdowns of
        // input/output, not extra tokens. Prefer the database's total_tokens.
        const resolvedRawTotal = rawTotal || (inp + out);
        if (source === 'openai_account' && !ledger.authoritative) {
          const usage = normalizeCodexUsage({
            total_tokens: resolvedRawTotal,
            input_tokens: inp,
            output_tokens: out,
            cached_input_tokens: cache,
          });
          for (const key of Object.keys(usage)) tokens.codex[key] += usage[key];
          addHistory(dt, 'codex', {
            total: usage.total,
            raw_total: usage.total,
            in: usage.input_total,
            out: usage.output,
            cache_read: usage.cache_read,
            cache_write: usage.cache_write,
          });
        } else if (source !== 'openai_account') {
          const s = { total: resolvedRawTotal, raw_total: resolvedRawTotal, in: Math.max(0, resolvedRawTotal - out), out, cache_read: cache, cache_write: 0 };
          for (const k of Object.keys(s)) tokens.codex_proxy[k] += s[k];
          addHistory(dt, 'codex_proxy', s);
        }
      }
    } catch {}
  }

  return tokens;
}

// ---------------------------------------------------------------------------
// Claude Code — per-turn & per-day history from session jsonl
// Claude Code writes per-request usage on each assistant message under
// `d.message.usage` (and some legacy/result entries under top-level `d.usage`).
// Streaming chunks for the same assistant response share `d.message.id` (or
// `d.requestId`), so we dedupe by message/request ID within each session file
// (keeping the highest-token final snapshot for that single turn), then SUM
// across all distinct turns and bucket each turn onto its own Beijing date.
// ---------------------------------------------------------------------------
function getClaudeTokens(home, options = {}) {
  const config = readTsalonConfig(home);
  const claudeRoots = uniqueResolvedDirs([
    path.join(home, '.claude'),
    ...(process.env.CLAUDE_CONFIG_DIR ? [process.env.CLAUDE_CONFIG_DIR] : []),
    ...splitEnvPathList(process.env.TSALON_CLAUDE_DIRS),
    ...(Array.isArray(config.claudeDirs) ? config.claudeDirs : []),
    ...discoverExtraToolRoots(home, ['.claude', 'claude'], options),
  ]);

  // --- snapshot fallback (per-project lastTotal*Tokens / legacy usage) ---
  const claudePaths = uniqueResolvedDirs([
    path.join(home, '.claude.json'),
    ...claudeRoots.map((r) => path.join(r, 'usage.json')),
    ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'Claude', 'usage.json')] : []),
    ...(process.env.LOCALAPPDATA ? [path.join(process.env.LOCALAPPDATA, 'Claude', 'usage.json')] : []),
  ]);
  let snapNetIn = 0, snapOut = 0, snapCr = 0, snapCw = 0;
  for (const cp of claudePaths) {
    if (!cp || !fileExists(cp)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(cp, 'utf8'));
      const projects = data.projects;
      if (projects && typeof projects === 'object') {
        for (const pv of Object.values(projects)) {
          if (!pv || typeof pv !== 'object') continue;
          snapNetIn += Number(pv.lastTotalInputTokens) || 0;
          snapOut += Number(pv.lastTotalOutputTokens) || 0;
          snapCr += Number(pv.lastTotalCacheReadInputTokens) || 0;
          snapCw += Number(pv.lastTotalCacheCreationInputTokens) || 0;
        }
      }
      const u = data.usage;
      if (u && typeof u === 'object') {
        snapNetIn += Number(u.input_tokens) || 0;
        snapOut += Number(u.output_tokens) || 0;
        snapCr += Number(u.cache_read_input_tokens) || 0;
        snapCw += Number(u.cache_creation_input_tokens) || 0;
      }
    } catch {}
  }
  const snapInclusiveIn = snapNetIn + snapCr + snapCw;
  const snapTotal = snapInclusiveIn + snapOut;

  // --- true lifetime + per-day history from session jsonl ---
  // Deduplicate message/request IDs globally across all discovered Claude
  // project roots so mirrored/synced directories never double-count turns.
  const globalTurnsByKey = new Map();
  const seenFiles = new Set();
  for (const root of claudeRoots) {
    const projectsDir = path.basename(root).toLowerCase() === 'projects'
      ? root
      : path.join(root, 'projects');
    if (!dirExists(projectsDir)) continue;
    const files = [];
    walk(projectsDir, (f) => {
      if (!f.endsWith('.jsonl')) return;
      const real = safeRealpath(f);
      const fk = process.platform === 'win32' ? real.toLowerCase() : real;
      if (seenFiles.has(fk)) return;
      seenFiles.add(fk);
      files.push(f);
    });
    for (const sf of files) {
      const fileTurns = new Map();
      const fileHash = sha256Hex(safeRealpath(sf)).slice(0, 12);
      let lastKnownDate = null;
      let fileMtimeDate = null;
      try {
        fileMtimeDate = beijingDateStr(fs.statSync(sf).mtime.toISOString());
      } catch {}
      try {
        const content = fs.readFileSync(sf, 'utf8');
        const lines = content.split('\n');
        for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
          const line = lines[lineIdx];
          if (!line.trim()) continue;
          let d;
          try { d = JSON.parse(line); } catch { continue; }
          if (!d || typeof d !== 'object') continue;
          const lineDate = beijingDateStr(d.timestamp);
          if (lineDate) lastKnownDate = lineDate;
          // Skip top-level CLI `result` rollups when message-level turns are
          // present, to avoid double-counting a session's assistant turns.
          if (d.type === 'result' && fileTurns.size > 0) continue;
          const msgObj = d.message && typeof d.message === 'object' ? d.message : null;
          const u = (msgObj?.usage && typeof msgObj.usage === 'object')
            ? msgObj.usage
            : (d.usage && typeof d.usage === 'object' ? d.usage : null);
          if (!u) continue;
          const netIn = Number(u.input_tokens) || 0;
          const outT = Number(u.output_tokens) || 0;
          const cwT = Number(u.cache_creation_input_tokens) || 0;
          const crT = Number(u.cache_read_input_tokens) || 0;
          const inclusiveIn = netIn + crT + cwT;
          const turnTotal = inclusiveIn + outT;
          if (turnTotal <= 0) continue;
          const rawModel = msgObj?.model || d.model || '';
          const model = rawModel ? normalizeCachedModelId(rawModel) : 'claude-3-5-sonnet';
          const resolvedModel = model === 'unknown' ? 'claude-3-5-sonnet' : model;
          const dedupKey = msgObj?.id
            ? `msg:${msgObj.id}`
            : (d.requestId ? `req:${d.requestId}` : `line:${fileHash}:${lineIdx}`);
          const prev = fileTurns.get(dedupKey);
          if (!prev || turnTotal >= prev.total) {
            fileTurns.set(dedupKey, {
              idHash: sha256Hex(dedupKey),
              date: lineDate || lastKnownDate || fileMtimeDate,
              model: resolvedModel,
              total: turnTotal,
              in: inclusiveIn,
              out: outT,
              cache_read: crT,
              cache_write: cwT,
            });
          }
        }
      } catch {}

      for (const [k, turn] of fileTurns.entries()) {
        const existing = globalTurnsByKey.get(k);
        if (!existing || turn.total >= existing.total) {
          globalTurnsByKey.set(k, turn);
        }
      }
    }
  }

  const dayMap = {}; // dateStr -> {total,raw_total,in,out,cache_read,cache_write,modelCounts,models,idHashes}
  const globalModelTotals = {}; // model -> { total, norm, in, out, cache_read, cache_write }
  const globalIdHashes = [];
  let jsonlTotal = 0;

  for (const turn of globalTurnsByKey.values()) {
    if (!turn.date) continue;
    if (!dayMap[turn.date]) {
      dayMap[turn.date] = {
        total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0,
        modelCounts: {}, models: {}, idHashes: [],
      };
    }
    const m = dayMap[turn.date];
    m.total += turn.total;
    m.raw_total += turn.total;
    m.in += turn.in;
    m.out += turn.out;
    m.cache_read += turn.cache_read;
    m.cache_write += turn.cache_write;
    m.modelCounts[turn.model] = (m.modelCounts[turn.model] || 0) + turn.total;
    if (!m.models[turn.model]) {
      m.models[turn.model] = { total: 0, raw_total: 0, norm: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
    }
    const dm = m.models[turn.model];
    dm.total += turn.total;
    dm.raw_total += turn.total;
    dm.norm += Math.max(0, turn.total - turn.cache_read - turn.cache_write);
    dm.in += turn.in;
    dm.out += turn.out;
    dm.cache_read += turn.cache_read;
    dm.cache_write += turn.cache_write;
    m.idHashes.push(turn.idHash);
    globalIdHashes.push(turn.idHash);
    if (!globalModelTotals[turn.model]) {
      globalModelTotals[turn.model] = { total: 0, norm: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
    }
    const gm = globalModelTotals[turn.model];
    gm.total += turn.total;
    gm.norm += Math.max(0, turn.total - turn.cache_read - turn.cache_write);
    gm.in += turn.in;
    gm.out += turn.out;
    gm.cache_read += turn.cache_read;
    gm.cache_write += turn.cache_write;
    jsonlTotal += turn.total;
  }

  const pickDominantModel = (counts) => {
    let best = 'claude-3-5-sonnet';
    let bestVal = 0;
    for (const [k, v] of Object.entries(counts || {})) {
      const amt = typeof v === 'number' ? v : (Number(v?.total) || 0);
      if (amt > bestVal) { bestVal = amt; best = k; }
    }
    return best;
  };

  // Keep the higher lifetime total between local JSONL and the .claude.json
  // snapshot so Claude Code's 30-day JSONL auto-cleanup never shrinks lifetime
  // totals. Still emit all available daily JSONL history (the server upserts
  // per date without erasing older dates) and preserve the observed model.
  const useJsonl = jsonlTotal > 0 && jsonlTotal >= snapTotal;
  const total = useJsonl ? jsonlTotal : snapTotal;
  const inT = useJsonl ? Object.values(dayMap).reduce((a, m) => a + m.in, 0) : snapInclusiveIn;
  const outT = useJsonl ? Object.values(dayMap).reduce((a, m) => a + m.out, 0) : snapOut;
  const crT = useJsonl ? Object.values(dayMap).reduce((a, m) => a + m.cache_read, 0) : snapCr;
  const cwT = useJsonl ? Object.values(dayMap).reduce((a, m) => a + m.cache_write, 0) : snapCw;

  const history = {};
  for (const [dateStr, m] of Object.entries(dayMap)) {
    const daySig = buildDaySignature(m.idHashes);
    history[dateStr] = {
      claude: {
        total: m.total,
        raw_total: m.raw_total,
        in: m.in,
        out: m.out,
        cache_read: m.cache_read,
        cache_write: m.cache_write,
        model: pickDominantModel(m.modelCounts),
        ...(Object.keys(m.models).length > 0 ? { models: m.models } : {}),
        ...(daySig ? { day_signature: daySig } : {}),
      },
    };
  }
  const dedup = useJsonl ? buildDedupMetadata(globalIdHashes) : null;
  const claudePayload = {
    ...formatTokens(total, inT, outT, crT, cwT),
    raw_total: Math.floor(total),
    norm: Math.max(0, Math.floor(total - crT - cwT)),
    model: jsonlTotal > 0 ? pickDominantModel(globalModelTotals) : 'claude-3-5-sonnet',
    ...(useJsonl && Object.keys(globalModelTotals).length > 0 ? { models: globalModelTotals } : {}),
    ...(dedup ? { dedup } : {}),
  };
  return { claude: claudePayload, history, historyComplete: jsonlTotal > 0 };
}

// ---------------------------------------------------------------------------
// Antigravity — exact token usage from conversations/*.db (gen_metadata protobuf)
// Each LLM call stores exact ChatModelUsage counters inside `gen_metadata.data`:
//   f1 (msg) -> f4 (msg): f2=net_new_input, f3=output, f5=cache_read, f7=request_id
//   f2 (packed varints): step_indices linking to `steps(idx).metadata` timestamps.
// Falls back to legacy directory byte estimation only if no .db usage exists.
// ---------------------------------------------------------------------------
function readProtoFields(buf) {
  const out = [];
  if (!buf || !buf.length) return out;
  let i = 0;
  const len = buf.length;
  while (i < len) {
    let tag = 0, shift = 0;
    while (i < len) {
      const b = buf[i++];
      tag += (b & 0x7f) * (2 ** shift);
      if (!(b & 0x80)) break;
      shift += 7;
      if (shift > 35) return out;
    }
    const f = Math.floor(tag / 8);
    const wire = tag & 7;
    if (f <= 0) break;
    if (wire === 0) {
      let val = 0, s = 0;
      while (i < len) {
        const b = buf[i++];
        val += (b & 0x7f) * (2 ** s);
        if (!(b & 0x80)) break;
        s += 7;
        if (s > 63) return out;
      }
      out.push({ f, wire, val });
    } else if (wire === 2) {
      let l = 0, s = 0;
      while (i < len) {
        const b = buf[i++];
        l += (b & 0x7f) * (2 ** s);
        if (!(b & 0x80)) break;
        s += 7;
        if (s > 35) return out;
      }
      if (l < 0 || i + l > len) break;
      out.push({ f, wire, buf: buf.subarray(i, i + l) });
      i += l;
    } else if (wire === 1) {
      if (i + 8 > len) break;
      i += 8;
    } else if (wire === 5) {
      if (i + 4 > len) break;
      i += 4;
    } else {
      break;
    }
  }
  return out;
}

function readPackedVarints(buf) {
  const vals = [];
  if (!buf || !buf.length) return vals;
  let i = 0;
  const len = buf.length;
  while (i < len) {
    let val = 0, s = 0;
    while (i < len) {
      const b = buf[i++];
      val += (b & 0x7f) * (2 ** s);
      if (!(b & 0x80)) break;
      s += 7;
      if (s > 49) return vals;
    }
    vals.push(val);
  }
  return vals;
}

function extractAntigravityTimestampDay(metaBuf) {
  if (!metaBuf || !metaBuf.length) return null;
  for (const fld of readProtoFields(metaBuf)) {
    if ((fld.f === 1 || fld.f === 6 || fld.f === 7 || fld.f === 8) && fld.wire === 2) {
      for (const sub of readProtoFields(fld.buf)) {
        if (sub.f === 1 && sub.wire === 0 && sub.val > 1_700_000_000 && sub.val < 2_500_000_000) {
          return beijingDateStr(new Date(sub.val * 1000).toISOString());
        }
      }
    }
  }
  return null;
}

function extractAntigravityConvDay(blob) {
  if (!blob || !blob.length) return null;
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  for (const fld of readProtoFields(buf)) {
    if (fld.f === 2 && fld.wire === 2) {
      const sub = readProtoFields(fld.buf).find((x) => x.f === 1 && x.wire === 0);
      if (sub && sub.val > 1_700_000_000 && sub.val < 2_500_000_000) {
        return beijingDateStr(new Date(sub.val * 1000).toISOString());
      }
    }
  }
  return null;
}

function parseAntigravityGenRows(genRows, dbNameHash) {
  const parsedGens = [];
  const neededSteps = new Set();
  for (const row of genRows) {
    if (!row?.data || !row.data.length) continue;
    const dataBuf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
    let f1Buf = null;
    let f2Buf = null;
    let f3Buf = null;
    for (const fld of readProtoFields(dataBuf)) {
      if (fld.f === 1 && fld.wire === 2) f1Buf = fld.buf;
      else if (fld.f === 2 && fld.wire === 2) f2Buf = fld.buf;
      else if (fld.f === 3 && fld.wire === 2) f3Buf = fld.buf;
    }
    if (!f1Buf) continue;
    let f4Buf = null;
    let rawModel = '';
    for (const sub of readProtoFields(f1Buf)) {
      if (sub.f === 4 && sub.wire === 2) f4Buf = sub.buf;
      else if (sub.f === 19 && sub.wire === 2 && sub.buf.length > 0 && sub.buf.length <= 128) {
        rawModel = Buffer.from(sub.buf).toString('utf8').trim();
      }
    }
    if (!f4Buf) continue;
    if (!rawModel && f3Buf) {
      const f3Model = readProtoFields(f3Buf).find((x) => x.f === 28 && x.wire === 2 && x.buf.length > 0 && x.buf.length <= 128);
      if (f3Model) rawModel = Buffer.from(f3Model.buf).toString('utf8').trim();
    }
    const model = rawModel ? normalizeCachedModelId(rawModel) : 'unknown';
    const usageFields = readProtoFields(f4Buf);
    const netIn = Math.floor(usageFields.find((x) => x.f === 2 && x.wire === 0)?.val || 0);
    const out = Math.floor(usageFields.find((x) => x.f === 3 && x.wire === 0)?.val || 0);
    const cacheRead = Math.floor(usageFields.find((x) => x.f === 5 && x.wire === 0)?.val || 0);
    const tot = netIn + out + cacheRead;
    if (tot <= 0 || tot > 1e10) continue;
    const reqBuf = usageFields.find((x) => x.f === 7 && x.wire === 2)?.buf;
    const rawReqId = reqBuf ? Buffer.from(reqBuf).toString('utf8').trim() : '';
    const reqHash = rawReqId ? sha256Hex(`ag:${rawReqId}`).slice(0, 16) : sha256Hex(`ag:${dbNameHash}:${row.idx}`).slice(0, 16);
    const stepIndices = f2Buf ? readPackedVarints(f2Buf) : [];
    const firstStep = stepIndices.length ? stepIndices[0] : null;
    if (firstStep !== null) neededSteps.add(firstStep);
    parsedGens.push({ reqHash, netIn, out, cacheRead, firstStep, model });
  }
  return { parsedGens, neededSteps };
}

async function parseAntigravityConversationDb(dbPath, fileStat) {
  const entries = [];
  const ns = await getNodeSqlite();
  const fallbackMtimeDay = beijingDateStr(new Date(fileStat.mtimeMs).toISOString());
  const dbNameHash = sha256Hex(path.basename(dbPath)).slice(0, 12);

  if (ns && ns.DatabaseSync) {
    const retryDelays = [120, 240];
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      let db;
      try {
        db = new ns.DatabaseSync(dbPath, { readOnly: true });
        try { db.exec('PRAGMA busy_timeout = 500'); } catch {}

        const hasGenTable = db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='gen_metadata' LIMIT 1",
        ).get();
        if (!hasGenTable) {
          db.close();
          return { ok: true, entries: [], skippedLargeWasm: false, walIgnored: false };
        }

        let convDay = null;
        try {
          const tmb = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 1').get();
          convDay = extractAntigravityConvDay(tmb?.data);
        } catch {}
        if (!convDay) convDay = fallbackMtimeDay;

        const genRows = db.prepare('SELECT idx, data FROM gen_metadata').all();
        const { parsedGens, neededSteps } = parseAntigravityGenRows(genRows, dbNameHash);
        const stepDayMap = new Map();
        if (neededSteps.size > 0) {
          try {
            const stmt = db.prepare('SELECT metadata FROM steps WHERE idx = ?');
            for (const stepIdx of neededSteps) {
              const stepRow = stmt.get(stepIdx);
              const day = extractAntigravityTimestampDay(stepRow?.metadata);
              if (day) stepDayMap.set(stepIdx, day);
            }
          } catch {}
        }

        for (const g of parsedGens) {
          const day = (g.firstStep !== null && stepDayMap.get(g.firstStep)) || convDay;
          if (!day) continue;
          entries.push([g.reqHash, day, g.netIn, g.out, g.cacheRead, g.model || 'unknown']);
        }
        db.close();
        return { ok: true, entries, skippedLargeWasm: false, walIgnored: false };
      } catch (err) {
        try { db?.close(); } catch {}
        entries.length = 0;
        if (isSqliteBusyError(err) && attempt < retryDelays.length) {
          await sleepMs(retryDelays[attempt]);
          continue;
        }
        return {
          ok: false,
          entries: [],
          reason: isSqliteBusyError(err) ? 'locked' : 'read_failed',
          skippedLargeWasm: false,
          walIgnored: false,
        };
      }
    }
  }

  // Fallback for Node < 22.5 without built-in node:sqlite: read via sql.js (WASM)
  let walIgnored = false;
  try {
    const walSt = fs.statSync(`${dbPath}-wal`);
    if (walSt.isFile() && walSt.size > 0) walIgnored = true;
  } catch {}
  if ((fileStat?.size || 0) > MAX_WASM_DB_BYTES) {
    return { ok: false, entries: [], reason: 'too_large_for_wasm', skippedLargeWasm: true, walIgnored };
  }
  const tmp = path.join(os.tmpdir(), `tsalon-ag-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    fs.copyFileSync(dbPath, tmp);
  } catch {
    return { ok: false, entries: [], reason: 'copy_failed', skippedLargeWasm: false, walIgnored };
  }
  let wasmDb;
  try {
    const SQL = await getSQL();
    wasmDb = new SQL.Database(fs.readFileSync(tmp));
    const tableCheck = wasmDb.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gen_metadata' LIMIT 1");
    if (!tableCheck?.[0]?.values?.length) {
      return { ok: true, entries: [], skippedLargeWasm: false, walIgnored };
    }
    let convDay = null;
    try {
      const tmbRes = wasmDb.exec('SELECT data FROM trajectory_metadata_blob LIMIT 1');
      convDay = extractAntigravityConvDay(tmbRes?.[0]?.values?.[0]?.[0]);
    } catch {}
    if (!convDay) convDay = fallbackMtimeDay;

    const genRes = wasmDb.exec('SELECT idx, data FROM gen_metadata');
    const genRows = (genRes?.[0]?.values || []).map(([idx, data]) => ({ idx, data }));
    const { parsedGens, neededSteps } = parseAntigravityGenRows(genRows, dbNameHash);
    const stepDayMap = new Map();
    if (neededSteps.size > 0) {
      try {
        const stmt = wasmDb.prepare('SELECT metadata FROM steps WHERE idx = ?');
        for (const stepIdx of neededSteps) {
          stmt.bind([stepIdx]);
          if (stmt.step()) {
            const meta = stmt.get()?.[0];
            const day = extractAntigravityTimestampDay(meta ? Buffer.from(meta) : null);
            if (day) stepDayMap.set(stepIdx, day);
          }
          stmt.reset();
        }
        stmt.free();
      } catch {}
    }

    for (const g of parsedGens) {
      const day = (g.firstStep !== null && stepDayMap.get(g.firstStep)) || convDay;
      if (!day) continue;
      entries.push([g.reqHash, day, g.netIn, g.out, g.cacheRead, g.model || 'unknown']);
    }
    return { ok: true, entries, skippedLargeWasm: false, walIgnored };
  } catch {
    return { ok: false, entries: [], reason: 'wasm_failed', skippedLargeWasm: false, walIgnored };
  } finally {
    try { wasmDb?.close(); } catch {}
    try { fs.unlinkSync(tmp); } catch {}
  }
}

async function getAntigravityTokens(home, options = {}) {
  const config = readTsalonConfig(home);
  const roots = uniqueResolvedDirs([
    path.join(home, '.gemini', 'antigravity'),
    ...(process.env.ANTIGRAVITY_HOME ? [process.env.ANTIGRAVITY_HOME] : []),
    ...splitEnvPathList(process.env.TSALON_ANTIGRAVITY_DIRS),
    ...(Array.isArray(config.antigravityDirs) ? config.antigravityDirs : []),
    ...discoverExtraToolRoots(home, [path.join('.gemini', 'antigravity'), 'antigravity'], options),
  ]);

  const dbFiles = [];
  const seenDbFiles = new Set();
  for (const root of roots) {
    const convDir = path.basename(root).toLowerCase() === 'conversations'
      ? root
      : path.join(root, 'conversations');
    if (!dirExists(convDir)) continue;
    let list = [];
    try { list = fs.readdirSync(convDir, { withFileTypes: true }); } catch { continue; }
    for (const entry of list) {
      if (!entry.isFile() || !entry.name.endsWith('.db')) continue;
      const full = path.join(convDir, entry.name);
      const real = safeRealpath(full);
      const fk = process.platform === 'win32' ? real.toLowerCase() : real;
      if (seenDbFiles.has(fk)) continue;
      seenDbFiles.add(fk);
      dbFiles.push(full);
    }
  }

  const cacheDir = path.join(home, '.tsalon');
  const cachePath = path.join(cacheDir, 'antigravity-cache-v2.json');
  const ANTIGRAVITY_CACHE_VERSION = 3;
  let cachedFiles = {};
  let priorCacheVersion = 0;
  try {
    const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if ((parsed?.version === 2 || parsed?.version === ANTIGRAVITY_CACHE_VERSION) && parsed.files && typeof parsed.files === 'object') {
      cachedFiles = parsed.files;
      priorCacheVersion = parsed.version;
    }
  } catch {}

  const nextCachedFiles = {};
  const dedupedCalls = new Map(); // reqHash -> { day, netIn, out, cacheRead, model }
  let parsedDbCount = 0;
  let lockedDbCount = 0;
  let skippedLargeWasmCount = 0;
  let walIgnoredCount = 0;

  for (const dbPath of dbFiles) {
    let stat;
    try { stat = fs.statSync(dbPath); } catch { continue; }
    // Include SQLite WAL file stat so uncheckpointed writes always invalidate cache.
    let walSize = 0;
    let walMtimeMs = 0;
    try {
      const walStat = fs.statSync(`${dbPath}-wal`);
      if (walStat.isFile()) {
        walSize = walStat.size;
        walMtimeMs = walStat.mtimeMs;
      }
    } catch {}
    const cacheKey = sha256Hex(`ag-db-v2|${safeRealpath(dbPath)}`);
    const cached = cachedFiles[cacheKey];
    const statMatches = Boolean(
      cached
      && cached.size === stat.size
      && cached.mtimeMs === stat.mtimeMs
      && (cached.walSize || 0) === walSize
      && (cached.walMtimeMs || 0) === walMtimeMs
      && Array.isArray(cached.entries),
    );
    // When migrating cache v2 -> v3 after a model-table update (e.g.
    // gemini-4-helium, claude-opus-5-6), automatically reparse any cached DB
    // that still has `unknown` entries so new models recover cleanly.
    const needsUnknownReparse = statMatches
      && (priorCacheVersion < ANTIGRAVITY_CACHE_VERSION || cached.schemaVersion !== ANTIGRAVITY_CACHE_VERSION)
      && cached.entries.some((e) => Array.isArray(e) && (!e[5] || e[5] === 'unknown'));

    let entries;
    if (statMatches && !needsUnknownReparse) {
      entries = cached.entries;
      nextCachedFiles[cacheKey] = { ...cached, schemaVersion: ANTIGRAVITY_CACHE_VERSION };
    } else {
      const parsed = await parseAntigravityConversationDb(dbPath, stat);
      if (parsed.skippedLargeWasm) skippedLargeWasmCount++;
      if (parsed.walIgnored) walIgnoredCount++;
      if (parsed.ok) {
        entries = parsed.entries;
        parsedDbCount++;
        nextCachedFiles[cacheKey] = {
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          walSize,
          walMtimeMs,
          schemaVersion: ANTIGRAVITY_CACHE_VERSION,
          entries,
        };
      } else {
        // Never overwrite valid prior cached entries with [] when SQLite is
        // temporarily locked/unreadable; preserve prior cache and retry later.
        lockedDbCount++;
        if (cached && Array.isArray(cached.entries)) {
          entries = cached.entries;
          nextCachedFiles[cacheKey] = cached;
        } else {
          entries = [];
        }
      }
    }
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length < 5) continue;
      const [reqHash, day, netIn, out, cacheRead, rawModel] = entry;
      if (typeof reqHash !== 'string' || typeof day !== 'string') continue;
      const model = typeof rawModel === 'string' && rawModel ? normalizeCachedModelId(rawModel) : 'unknown';
      const cand = {
        day,
        netIn: Number(netIn) || 0,
        out: Number(out) || 0,
        cacheRead: Number(cacheRead) || 0,
        model,
      };
      const prev = dedupedCalls.get(reqHash);
      const candTotal = cand.netIn + cand.out + cand.cacheRead;
      const prevTotal = prev ? (prev.netIn + prev.out + prev.cacheRead) : -1;
      if (!prev || candTotal > prevTotal || (candTotal === prevTotal && prev.model === 'unknown' && cand.model !== 'unknown')) {
        dedupedCalls.set(reqHash, cand);
      }
    }
  }

  if (skippedLargeWasmCount > 0) {
    console.warn(`  ⚠ Skipped ${skippedLargeWasmCount} Antigravity DB(s) > 256MB under sql.js fallback (Node ${process.version}). Upgrade to Node 22.5+ for native SQLite support.`);
  }
  if (walIgnoredCount > 0) {
    console.warn(`  ⚠ ${walIgnoredCount} Antigravity DB(s) have active -wal files that sql.js cannot read on Node ${process.version}. Upgrade to Node 22.5+ to capture recent writes.`);
  }
  if (lockedDbCount > 0 && skippedLargeWasmCount === 0) {
    console.warn(`  ⚠ ${lockedDbCount} Antigravity DB(s) were busy/unreadable during scan; preserved prior cache and will retry on next sync.`);
  }

  if (dbFiles.length > 0 && (parsedDbCount > 0 || priorCacheVersion !== ANTIGRAVITY_CACHE_VERSION || Object.keys(nextCachedFiles).length !== Object.keys(cachedFiles).length)) {
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      const tmp = `${cachePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: ANTIGRAVITY_CACHE_VERSION, files: nextCachedFiles }));
      fs.renameSync(tmp, cachePath);
    } catch {}
  }

  if (dedupedCalls.size > 0) {
    const dayMap = {};
    const globalModelTotals = {};
    const allHashes = [];
    let total = 0, norm = 0, inp = 0, out = 0, cacheRead = 0;
    for (const [reqHash, call] of dedupedCalls.entries()) {
      const callIn = call.netIn + call.cacheRead;
      const callTotal = callIn + call.out;
      const callNorm = call.netIn + call.out;
      const callModel = call.model || 'unknown';
      total += callTotal;
      norm += callNorm;
      inp += callIn;
      out += call.out;
      cacheRead += call.cacheRead;
      allHashes.push(reqHash);
      if (!globalModelTotals[callModel]) {
        globalModelTotals[callModel] = { total: 0, norm: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
      }
      const gm = globalModelTotals[callModel];
      gm.total += callTotal;
      gm.norm += callNorm;
      gm.in += callIn;
      gm.out += call.out;
      gm.cache_read += call.cacheRead;

      if (!dayMap[call.day]) {
        dayMap[call.day] = { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0, models: {}, hashes: [] };
      }
      const dm = dayMap[call.day];
      dm.total += callTotal;
      dm.raw_total += callTotal;
      dm.in += callIn;
      dm.out += call.out;
      dm.cache_read += call.cacheRead;
      dm.hashes.push(reqHash);
      if (!dm.models[callModel]) {
        dm.models[callModel] = { total: 0, raw_total: 0, norm: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
      }
      const dmm = dm.models[callModel];
      dmm.total += callTotal;
      dmm.raw_total += callTotal;
      dmm.norm += callNorm;
      dmm.in += callIn;
      dmm.out += call.out;
      dmm.cache_read += call.cacheRead;
    }

    const pickDominantAgModel = (modelsObj) => {
      let bestKnown = '';
      let bestKnownVal = 0;
      for (const [k, v] of Object.entries(modelsObj || {})) {
        if (!k || k === 'unknown') continue;
        const amt = Number(v?.total) || 0;
        if (amt > bestKnownVal) { bestKnownVal = amt; bestKnown = k; }
      }
      return bestKnown || 'unknown';
    };

    const history = {};
    for (const [day, dm] of Object.entries(dayMap)) {
      const daySig = buildDaySignature(dm.hashes);
      history[day] = {
        antigravity: {
          total: dm.total,
          raw_total: dm.raw_total,
          in: dm.in,
          out: dm.out,
          cache_read: dm.cache_read,
          cache_write: 0,
          model: pickDominantAgModel(dm.models),
          ...(Object.keys(dm.models).length > 0 ? { models: dm.models } : {}),
          ...(daySig ? { day_signature: daySig } : {}),
        },
      };
    }
    const dedup = buildDedupMetadata(allHashes);
    return {
      antigravity: {
        ...formatTokens(total, inp, out, cacheRead, 0),
        raw_total: Math.floor(total),
        norm: Math.floor(norm),
        model: pickDominantAgModel(globalModelTotals),
        ...(Object.keys(globalModelTotals).length > 0 ? { models: globalModelTotals } : {}),
        ...(dedup ? { dedup } : {}),
      },
      history,
      historyComplete: true,
    };
  }

  // Fallback for older/non-SQLite Antigravity installations
  return {
    antigravity: scanAgentLogs(home, '.gemini/antigravity'),
    history: {},
    historyComplete: false,
  };
}

// ---------------------------------------------------------------------------
// generic app / extension / agent-log scanners (byte estimates)
// ---------------------------------------------------------------------------
function scanGenericApp(home, folderNames) {
  const dirs = [];
  for (const fn of folderNames) dirs.push(path.join(home, 'Library', 'Application Support', fn));
  const appdata = process.env.APPDATA || '';
  const localappdata = process.env.LOCALAPPDATA || '';
  for (const fn of folderNames) {
    if (appdata) dirs.push(path.join(appdata, fn));
    if (localappdata) dirs.push(path.join(localappdata, fn));
  }
  for (const fn of folderNames) dirs.push(path.join(home, '.config', fn));
  const exts = ['.json', '.log', '.txt', '.db', '.sqlite', '.vscdb', '.jsonl'];
  return formatTokens(estimateTokensFromDirs(dirs, exts));
}

function scanGenericExtension(home, keywords) {
  const dirs = [];
  const extDir = path.join(home, '.vscode', 'extensions');
  if (dirExists(extDir)) {
    let entries = [];
    try { entries = fs.readdirSync(extDir); } catch { entries = []; }
    for (const d of entries) {
      if (keywords.some((kw) => d.toLowerCase().includes(kw.toLowerCase()))) {
        dirs.push(path.join(extDir, d));
      }
    }
  }
  for (const base of [
    path.join(home, 'Library', 'Application Support', 'Code', 'User', 'globalStorage'),
    path.join(home, '.config', 'Code', 'User', 'globalStorage'),
    ...(process.env.APPDATA ? [
      path.join(process.env.APPDATA, 'Code', 'User', 'globalStorage'),
      path.join(process.env.APPDATA, 'Code - Insiders', 'User', 'globalStorage'),
    ] : []),
  ]) {
    if (!dirExists(base)) continue;
    let entries = [];
    try { entries = fs.readdirSync(base); } catch { entries = []; }
    for (const d of entries) {
      if (keywords.some((kw) => d.toLowerCase().includes(kw.toLowerCase()))) {
        dirs.push(path.join(base, d));
      }
    }
  }
  const exts = ['.json', '.log', '.txt', '.db', '.sqlite', '.vscdb', '.jsonl'];
  return formatTokens(estimateTokensFromDirs(dirs, exts));
}

function scanAgentLogs(home, folderName) {
  return formatTokens(estimateTokensFromDirs([path.join(home, folderName)], ['.jsonl', '.json', '.log', '.txt']));
}

// ---------------------------------------------------------------------------
// WorkBuddy (SQLite session_usage, WorkBuddy's own billing metric + dated history)
// ---------------------------------------------------------------------------
async function scanWorkbuddy(home, options = {}) {
  const config = readTsalonConfig(home);
  const appData = scopedEnvDir(process.env.APPDATA, home);
  const candidates = [
    path.join(home, '.workbuddy', 'workbuddy.db'),
    ...(appData ? [path.join(appData, 'workbuddy', 'workbuddy.db')] : []),
    ...splitEnvPathList(process.env.TSALON_WORKBUDDY_DIRS).map((d) => (d.toLowerCase().endsWith('.db') ? d : path.join(d, 'workbuddy.db'))),
    ...(Array.isArray(config.workbuddyDirs) ? config.workbuddyDirs.map((d) => (String(d).toLowerCase().endsWith('.db') ? d : path.join(d, 'workbuddy.db'))) : []),
    ...discoverExtraToolRoots(home, ['.workbuddy', 'workbuddy'], options).map((d) => path.join(d, 'workbuddy.db')),
  ];
  const seen = new Set();
  const dbPaths = [];
  for (const p of candidates) {
    if (!p || !fileExists(p)) continue;
    const real = safeRealpath(p);
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(key)) continue;
    seen.add(key);
    dbPaths.push(p);
  }

  let total = 0;
  let datedTotal = 0;
  const dayTotals = Object.create(null);
  const preferredTsCols = ['created_at', 'updated_at', 'timestamp', 'started_at', 'ended_at', 'createdat', 'updatedat', 'date', 'day'];

  for (const dbPath of dbPaths) {
    try {
      const cols = await queryRows(dbPath, 'PRAGMA table_info(session_usage)');
      const colNames = cols.map((r) => String(r?.[1] || '')).filter(Boolean);
      const tsCol = preferredTsCols
        .map((want) => colNames.find((c) => c.toLowerCase() === want))
        .find(Boolean);
      if (tsCol && /^[A-Za-z_][A-Za-z0-9_]*$/.test(tsCol)) {
        const rows = await queryRows(dbPath, `SELECT used, "${tsCol}" FROM session_usage`);
        for (const row of rows) {
          const amt = parseInt(row?.[0]) || 0;
          if (amt <= 0) continue;
          total += amt;
          const day = extractDateFromValue(row?.[1]);
          if (day) {
            dayTotals[day] = (dayTotals[day] || 0) + amt;
            datedTotal += amt;
          }
        }
      } else {
        const rows = await queryRows(dbPath, 'SELECT SUM(used) FROM session_usage');
        if (rows && rows[0] && rows[0][0]) total += parseInt(rows[0][0]) || 0;
      }
    } catch {}
  }

  const history = {};
  for (const [day, dayAmt] of Object.entries(dayTotals)) {
    if (dayAmt > 0) history[day] = { workbuddy: formatTokens(dayAmt) };
  }
  const result = formatTokens(total);
  Object.defineProperty(result, '_history', { value: history, enumerable: false });
  Object.defineProperty(result, '_historyComplete', {
    value: total > 0 && datedTotal === total,
    enumerable: false,
  });
  return result;
}

// ---------------------------------------------------------------------------
// Gemini CLI (~/.gemini/tmp/*/chats/session-*.json) — exact tokens & daily history
// ---------------------------------------------------------------------------
function getGeminiCliTokens(home, options = {}) {
  const config = readTsalonConfig(home);
  const roots = uniqueResolvedDirs([
    path.join(home, '.gemini'),
    ...(process.env.GEMINI_CLI_HOME ? [process.env.GEMINI_CLI_HOME] : []),
    ...splitEnvPathList(process.env.TSALON_GEMINI_DIRS),
    ...(Array.isArray(config.geminiDirs) ? config.geminiDirs : []),
    ...discoverExtraToolRoots(home, ['.gemini', 'gemini'], options),
  ]);

  const chatFiles = [];
  const seenFiles = new Set();
  const pushJsonFile = (full) => {
    if (!full.toLowerCase().endsWith('.json') || !fileExists(full)) return;
    const real = safeRealpath(full);
    const fk = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seenFiles.has(fk)) return;
    seenFiles.add(fk);
    chatFiles.push(full);
  };

  for (const root of roots) {
    if (!dirExists(root)) continue;
    const base = path.basename(root).toLowerCase();
    if (base === 'chats') {
      try {
        for (const e of fs.readdirSync(root, { withFileTypes: true })) {
          if (e.isFile()) pushJsonFile(path.join(root, e.name));
        }
      } catch {}
      continue;
    }
    const tmpDir = base === 'tmp' ? root : path.join(root, 'tmp');
    if (dirExists(tmpDir)) {
      let projectDirs = [];
      try { projectDirs = fs.readdirSync(tmpDir, { withFileTypes: true }); } catch { projectDirs = []; }
      for (const proj of projectDirs) {
        if (!proj.isDirectory()) continue;
        const chatsDir = path.join(tmpDir, proj.name, 'chats');
        if (!dirExists(chatsDir)) continue;
        try {
          for (const e of fs.readdirSync(chatsDir, { withFileTypes: true })) {
            if (e.isFile()) pushJsonFile(path.join(chatsDir, e.name));
          }
        } catch {}
      }
    }
  }

  const turns = new Map();
  for (const file of chatFiles) {
    let stat;
    try {
      stat = fs.statSync(file);
      if (stat.size > 64 * 1024 * 1024) continue;
    } catch { continue; }
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    if (!parsed || typeof parsed !== 'object') continue;
    const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
    const sessionId = String(parsed.sessionId || parsed.id || sha256Hex(safeRealpath(file)).slice(0, 12));
    const fallbackDay = extractDateFromValue(parsed.lastUpdated || parsed.startTime)
      || beijingDateStr(stat.mtime.toISOString());

    for (let idx = 0; idx < messages.length; idx++) {
      const msg = messages[idx];
      if (!msg || typeof msg !== 'object') continue;
      const t = (msg.tokens && typeof msg.tokens === 'object')
        ? msg.tokens
        : (msg.usage && typeof msg.usage === 'object' ? msg.usage : null);
      if (!t) continue;
      const rawIn = Number(t.input ?? t.input_tokens ?? t.promptTokenCount) || 0;
      const outT = (Number(t.output ?? t.output_tokens ?? t.candidatesTokenCount) || 0)
        + (Number(t.thoughts ?? t.thoughtsTokenCount) || 0)
        + (Number(t.tool ?? t.toolTokenCount) || 0);
      const crT = Number(t.cached ?? t.cached_tokens ?? t.cachedContentTokenCount) || 0;
      const inclusiveIn = Math.max(rawIn, crT);
      const turnTotal = Math.max(Number(t.total ?? t.total_tokens ?? t.totalTokenCount) || 0, inclusiveIn + outT);
      if (turnTotal <= 0) continue;
      const rawModel = msg.model || parsed.model || '';
      const normModel = rawModel ? normalizeCachedModelId(rawModel) : 'gemini-2.5-pro';
      const resolvedModel = normModel === 'unknown' ? 'gemini-2.5-pro' : normModel;
      const day = extractDateFromValue(msg.timestamp) || fallbackDay;
      if (!day) continue;
      const key = msg.id ? `gcli:${msg.id}` : `gcli:${sessionId}:${idx}`;
      const idHash = sha256Hex(key);
      const prev = turns.get(key);
      if (!prev || turnTotal >= prev.total) {
        turns.set(key, {
          idHash,
          day,
          model: resolvedModel,
          total: Math.floor(turnTotal),
          in: Math.floor(inclusiveIn),
          out: Math.floor(outT),
          cache_read: Math.floor(crT),
          cache_write: 0,
        });
      }
    }
  }

  return buildExactToolResult('gemini', turns, 'gemini-2.5-pro');
}

// ---------------------------------------------------------------------------
// OpenCode (SQLite opencode.db + legacy storage/message/*.json) — exact tokens
// ---------------------------------------------------------------------------
async function getOpenCodeTokens(home, options = {}) {
  const config = readTsalonConfig(home);
  const xdgData = scopedEnvDir(process.env.XDG_DATA_HOME, home);
  const appData = scopedEnvDir(process.env.APPDATA, home);
  const localAppData = scopedEnvDir(process.env.LOCALAPPDATA, home);
  const roots = uniqueResolvedDirs([
    path.join(home, '.local', 'share', 'opencode'),
    ...(xdgData ? [path.join(xdgData, 'opencode')] : []),
    path.join(home, 'Library', 'Application Support', 'opencode'),
    ...(appData ? [path.join(appData, 'opencode')] : []),
    ...(localAppData ? [path.join(localAppData, 'opencode')] : []),
    ...splitEnvPathList(process.env.TSALON_OPENCODE_DIRS),
    ...(Array.isArray(config.opencodeDirs) ? config.opencodeDirs : []),
    ...discoverExtraToolRoots(home, [path.join('.local', 'share', 'opencode'), '.opencode', 'opencode'], options),
  ]);

  const turns = new Map();
  const recordOpenCodeMsg = (rawId, dataObj, fallbackTs) => {
    if (!dataObj || typeof dataObj !== 'object') return;
    if (dataObj.role && dataObj.role !== 'assistant') return;
    const t = dataObj.tokens;
    if (!t || typeof t !== 'object') return;
    const netIn = Number(t.input) || 0;
    const outT = (Number(t.output) || 0) + (Number(t.reasoning) || 0);
    const crT = Number(t.cache?.read ?? t.cacheRead) || 0;
    const cwT = Number(t.cache?.write ?? t.cacheWrite) || 0;
    const inclusiveIn = netIn + crT + cwT;
    const turnTotal = inclusiveIn + outT;
    if (turnTotal <= 0) return;
    const day = extractDateFromValue(dataObj.time?.completed ?? dataObj.time?.created ?? fallbackTs);
    if (!day) return;
    const rawModel = dataObj.modelID || dataObj.model || '';
    const model = rawModel ? normalizeCachedModelId(rawModel) : 'unknown';
    const key = `oc:${rawId || sha256Hex(`${day}|${turnTotal}|${outT}|${rawModel}`).slice(0, 16)}`;
    const prev = turns.get(key);
    if (!prev || turnTotal >= prev.total) {
      turns.set(key, {
        idHash: sha256Hex(key),
        day,
        model,
        total: Math.floor(turnTotal),
        in: Math.floor(inclusiveIn),
        out: Math.floor(outT),
        cache_read: Math.floor(crT),
        cache_write: Math.floor(cwT),
      });
    }
  };

  const ns = await getNodeSqlite();
  const seenDbs = new Set();
  for (const root of roots) {
    const dbPath = root.toLowerCase().endsWith('.db') ? root : path.join(root, 'opencode.db');
    if (fileExists(dbPath)) {
      const realDb = safeRealpath(dbPath);
      const dk = process.platform === 'win32' ? realDb.toLowerCase() : realDb;
      if (!seenDbs.has(dk)) {
        seenDbs.add(dk);
        let parsedNative = false;
        if (ns && ns.DatabaseSync) {
          let db;
          try {
            db = new ns.DatabaseSync(dbPath, { readOnly: true });
            try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
            const hasMsg = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='message' LIMIT 1").get();
            if (hasMsg) {
              const stmt = db.prepare('SELECT id, time_created, data FROM message');
              for (const row of stmt.iterate()) {
                if (!row?.data) continue;
                try {
                  const dataObj = typeof row.data === 'string' ? JSON.parse(row.data) : JSON.parse(Buffer.from(row.data).toString('utf8'));
                  recordOpenCodeMsg(row.id, dataObj, row.time_created);
                } catch {}
              }
            }
            parsedNative = true;
          } catch {
            parsedNative = false;
          } finally {
            try { db?.close(); } catch {}
          }
        }
        if (!parsedNative) {
          try {
            const rows = await queryRows(dbPath, 'SELECT id, time_created, data FROM message');
            for (const row of rows) {
              if (!row?.[2]) continue;
              try {
                recordOpenCodeMsg(row[0], JSON.parse(String(row[2])), row[1]);
              } catch {}
            }
          } catch {}
        }
      }
    }

    // Legacy JSON layout: <root>/storage/message/<sessionId>/<msgId>.json
    const msgDir = path.join(root, 'storage', 'message');
    if (dirExists(msgDir)) {
      let count = 0;
      walk(msgDir, (f) => {
        if (count >= 50_000 || !f.endsWith('.json')) return;
        count++;
        try {
          const st = fs.statSync(f);
          if (st.size > 10 * 1024 * 1024) return;
          const dataObj = JSON.parse(fs.readFileSync(f, 'utf8'));
          const fallbackId = dataObj.id || path.basename(f, '.json');
          recordOpenCodeMsg(fallbackId, dataObj, st.mtimeMs);
        } catch {}
      });
    }
  }

  return buildExactToolResult('opencode', turns, 'unknown');
}

function buildExactToolResult(toolKey, turns, defaultModel) {
  if (turns.size === 0) {
    return { [toolKey]: formatTokens(0), history: {}, historyComplete: false };
  }
  const dayMap = {};
  const globalModelTotals = {};
  const allHashes = [];
  let total = 0, norm = 0, inp = 0, out = 0, cacheRead = 0, cacheWrite = 0;

  for (const turn of turns.values()) {
    const turnNorm = Math.max(0, turn.total - turn.cache_read - turn.cache_write);
    total += turn.total;
    norm += turnNorm;
    inp += turn.in;
    out += turn.out;
    cacheRead += turn.cache_read;
    cacheWrite += turn.cache_write;
    allHashes.push(turn.idHash);

    const m = turn.model || defaultModel;
    if (!globalModelTotals[m]) {
      globalModelTotals[m] = { total: 0, norm: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
    }
    const gm = globalModelTotals[m];
    gm.total += turn.total;
    gm.norm += turnNorm;
    gm.in += turn.in;
    gm.out += turn.out;
    gm.cache_read += turn.cache_read;
    gm.cache_write += turn.cache_write;

    if (!dayMap[turn.day]) {
      dayMap[turn.day] = { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0, models: {}, hashes: [] };
    }
    const dm = dayMap[turn.day];
    dm.total += turn.total;
    dm.raw_total += turn.total;
    dm.in += turn.in;
    dm.out += turn.out;
    dm.cache_read += turn.cache_read;
    dm.cache_write += turn.cache_write;
    dm.hashes.push(turn.idHash);
    if (!dm.models[m]) {
      dm.models[m] = { total: 0, raw_total: 0, norm: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
    }
    const dmm = dm.models[m];
    dmm.total += turn.total;
    dmm.raw_total += turn.total;
    dmm.norm += turnNorm;
    dmm.in += turn.in;
    dmm.out += turn.out;
    dmm.cache_read += turn.cache_read;
    dmm.cache_write += turn.cache_write;
  }

  const pickDominant = (modelsObj) => {
    let best = '';
    let bestVal = 0;
    for (const [k, v] of Object.entries(modelsObj || {})) {
      if (!k || k === 'unknown') continue;
      const amt = Number(v?.total) || 0;
      if (amt > bestVal) { bestVal = amt; best = k; }
    }
    return best || defaultModel;
  };

  const history = {};
  for (const [day, dm] of Object.entries(dayMap)) {
    const daySig = buildDaySignature(dm.hashes);
    history[day] = {
      [toolKey]: {
        total: dm.total,
        raw_total: dm.raw_total,
        in: dm.in,
        out: dm.out,
        cache_read: dm.cache_read,
        cache_write: dm.cache_write,
        model: pickDominant(dm.models),
        ...(Object.keys(dm.models).length > 0 ? { models: dm.models } : {}),
        ...(daySig ? { day_signature: daySig } : {}),
      },
    };
  }
  const dedup = buildDedupMetadata(allHashes);
  return {
    [toolKey]: {
      ...formatTokens(total, inp, out, cacheRead, cacheWrite),
      raw_total: Math.floor(total),
      norm: Math.floor(norm),
      model: pickDominant(globalModelTotals),
      ...(Object.keys(globalModelTotals).length > 0 ? { models: globalModelTotals } : {}),
      ...(dedup ? { dedup } : {}),
    },
    history,
    historyComplete: true,
  };
}

// ---------------------------------------------------------------------------
// Windsurf / Codeium Cascade (cascade/*.pb + state.vscdb)
// ---------------------------------------------------------------------------
async function getWindsurfTokens(home, options = {}) {
  const config = readTsalonConfig(home);
  const cascadeDirs = uniqueResolvedDirs([
    path.join(home, '.codeium', 'windsurf', 'cascade'),
    ...splitEnvPathList(process.env.TSALON_WINDSURF_DIRS).map((d) => (
      path.basename(d).toLowerCase() === 'cascade' ? d : path.join(d, 'cascade')
    )),
    ...(Array.isArray(config.windsurfDirs) ? config.windsurfDirs.map((d) => (
      path.basename(String(d)).toLowerCase() === 'cascade' ? d : path.join(d, 'cascade')
    )) : []),
    ...discoverExtraToolRoots(home, [path.join('.codeium', 'windsurf', 'cascade'), path.join('.windsurf', 'cascade')], options),
  ]);

  let tokens = estimateTokensFromDirs(cascadeDirs, ['.pb', '.json', '.jsonl']);

  const appData = scopedEnvDir(process.env.APPDATA, home);
  const vscdbCandidates = [
    path.join(home, 'Library', 'Application Support', 'Windsurf', 'User', 'globalStorage', 'state.vscdb'),
    path.join(home, '.config', 'Windsurf', 'User', 'globalStorage', 'state.vscdb'),
    ...(appData ? [path.join(appData, 'Windsurf', 'User', 'globalStorage', 'state.vscdb')] : []),
    ...discoverExtraToolRoots(home, [path.join('.config', 'Windsurf'), 'Windsurf'], options)
      .map((d) => path.join(d, 'User', 'globalStorage', 'state.vscdb')),
  ];
  const seenDbs = new Set();
  for (const p of vscdbCandidates) {
    if (!fileExists(p)) continue;
    const real = safeRealpath(p);
    const dk = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seenDbs.has(dk)) continue;
    seenDbs.add(dk);
    try {
      const rows = await queryRows(
        p,
        "SELECT value FROM ItemTable WHERE key LIKE '%cascade%' OR key LIKE '%codeium%' OR key LIKE '%chat%'",
      );
      for (const row of rows) {
        if (row?.[0]) tokens += Math.floor(String(row[0]).length / 3);
      }
    } catch {}
  }

  return formatTokens(tokens);
}

// ---------------------------------------------------------------------------
// GitHub Copilot Chat (VS Code workspaceStorage/*/chatSessions/*.json)
// ---------------------------------------------------------------------------
function getCopilotTokens(home, options = {}) {
  const config = readTsalonConfig(home);
  const appData = scopedEnvDir(process.env.APPDATA, home);
  const vscodeUserRoots = uniqueResolvedDirs([
    path.join(home, 'Library', 'Application Support', 'Code', 'User'),
    path.join(home, 'Library', 'Application Support', 'Code - Insiders', 'User'),
    path.join(home, '.config', 'Code', 'User'),
    path.join(home, '.config', 'Code - Insiders', 'User'),
    ...(appData ? [
      path.join(appData, 'Code', 'User'),
      path.join(appData, 'Code - Insiders', 'User'),
    ] : []),
    ...splitEnvPathList(process.env.TSALON_COPILOT_DIRS),
    ...(Array.isArray(config.copilotDirs) ? config.copilotDirs : []),
    ...discoverExtraToolRoots(home, [path.join('.config', 'Code', 'User'), path.join('.config', 'Code - Insiders', 'User')], options),
  ]);

  const sessionFiles = [];
  const seenFiles = new Set();
  const addChatDir = (dir) => {
    if (!dirExists(dir)) return;
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!e.isFile() || !e.name.endsWith('.json')) continue;
        const full = path.join(dir, e.name);
        const real = safeRealpath(full);
        const fk = process.platform === 'win32' ? real.toLowerCase() : real;
        if (seenFiles.has(fk)) continue;
        seenFiles.add(fk);
        sessionFiles.push(full);
      }
    } catch {}
  };

  for (const userRoot of vscodeUserRoots) {
    if (!dirExists(userRoot)) continue;
    const base = path.basename(userRoot).toLowerCase();
    if (base === 'chatsessions' || base === 'emptywindowchatsessions') {
      addChatDir(userRoot);
      continue;
    }
    addChatDir(path.join(userRoot, 'globalStorage', 'emptyWindowChatSessions'));
    const wsDir = path.join(userRoot, 'workspaceStorage');
    if (dirExists(wsDir)) {
      let workspaces = [];
      try { workspaces = fs.readdirSync(wsDir, { withFileTypes: true }); } catch { workspaces = []; }
      for (const ws of workspaces) {
        if (!ws.isDirectory()) continue;
        addChatDir(path.join(wsDir, ws.name, 'chatSessions'));
      }
    }
  }

  const seenReqs = new Map();
  let scannedFiles = 0;
  for (const file of sessionFiles) {
    if (scannedFiles >= 10_000) break;
    scannedFiles++;
    let st;
    try {
      st = fs.statSync(file);
      if (st.size > 32 * 1024 * 1024) continue;
    } catch { continue; }
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.requests)) continue;
    const sessionId = String(parsed.sessionId || sha256Hex(safeRealpath(file)).slice(0, 12));
    const fallbackDay = extractDateFromValue(parsed.lastMessageDate || parsed.creationDate)
      || beijingDateStr(st.mtime.toISOString());

    for (let idx = 0; idx < parsed.requests.length; idx++) {
      const req = parsed.requests[idx];
      if (!req || typeof req !== 'object') continue;
      const usage = req.result?.metadata?.usage || req.usage;
      let reqTotal = 0, reqIn = 0, reqOut = 0;
      if (usage && typeof usage === 'object' && ((Number(usage.promptTokens) || 0) > 0 || (Number(usage.completionTokens) || 0) > 0)) {
        reqIn = Number(usage.promptTokens) || 0;
        reqOut = Number(usage.completionTokens) || 0;
        reqTotal = reqIn + reqOut;
      } else {
        let chars = 0;
        if (typeof req.message?.text === 'string') chars += req.message.text.length;
        else if (typeof req.message === 'string') chars += req.message.length;
        if (Array.isArray(req.response)) {
          for (const part of req.response) {
            if (typeof part?.value === 'string') chars += part.value.length;
            else if (typeof part?.content?.value === 'string') chars += part.content.value.length;
          }
        } else if (typeof req.response === 'string') {
          chars += req.response.length;
        }
        reqTotal = Math.floor(chars / 3);
      }
      if (reqTotal <= 0) continue;
      const day = extractDateFromValue(req.timestamp) || fallbackDay;
      const key = req.requestId ? `cop:${req.requestId}` : `cop:${sessionId}:${idx}`;
      const prev = seenReqs.get(key);
      if (!prev || reqTotal >= prev.total) {
        seenReqs.set(key, { day, total: Math.floor(reqTotal), in: Math.floor(reqIn), out: Math.floor(reqOut) });
      }
    }
  }

  let total = 0, inp = 0, out = 0, datedTotal = 0;
  const dayBuckets = {};
  for (const r of seenReqs.values()) {
    total += r.total;
    inp += r.in;
    out += r.out;
    if (r.day) {
      datedTotal += r.total;
      if (!dayBuckets[r.day]) dayBuckets[r.day] = { total: 0, in: 0, out: 0 };
      dayBuckets[r.day].total += r.total;
      dayBuckets[r.day].in += r.in;
      dayBuckets[r.day].out += r.out;
    }
  }
  const history = {};
  for (const [day, b] of Object.entries(dayBuckets)) {
    if (b.total > 0) history[day] = { copilot: formatTokens(b.total, b.in, b.out) };
  }
  return {
    copilot: formatTokens(total, inp, out),
    history,
    historyComplete: total > 0 && datedTotal === total,
  };
}

// ---------------------------------------------------------------------------
// Aider (~/.aider.chat.history.md split by `# aider chat started at YYYY-MM-DD`)
// ---------------------------------------------------------------------------
function getAiderTokens(home, options = {}) {
  const config = readTsalonConfig(home);
  const candidates = [
    path.join(home, '.aider.chat.history.md'),
    ...splitEnvPathList(process.env.TSALON_AIDER_FILES),
    ...(Array.isArray(config.aiderFiles) ? config.aiderFiles : []),
    ...(Array.isArray(config.aiderDirs) ? config.aiderDirs.map((d) => path.join(d, '.aider.chat.history.md')) : []),
    ...discoverExtraToolRoots(home, ['.', '.aider', 'aider'], options)
      .map((d) => path.join(d, '.aider.chat.history.md')),
  ];

  const seenFiles = new Set();
  const files = [];
  for (const p of candidates) {
    if (!p || !fileExists(p)) continue;
    const real = safeRealpath(p);
    const fk = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seenFiles.has(fk)) continue;
    seenFiles.add(fk);
    files.push(p);
  }

  const dayChars = Object.create(null);
  let totalChars = 0;
  let datedChars = 0;
  const headerRe = /^#\s+aider chat started at\s+(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?/i;

  for (const file of files) {
    let st;
    try {
      st = fs.statSync(file);
      if (st.size <= 0 || st.size > 64 * 1024 * 1024) continue;
    } catch { continue; }
    let content;
    try { content = fs.readFileSync(file, 'utf8'); } catch { continue; }
    let currentDay = beijingDateStr(st.mtime.toISOString());
    for (const line of content.split(/\r?\n/)) {
      const m = headerRe.exec(line);
      if (m) {
        currentDay = m[1];
        continue;
      }
      if (!line.trim()) continue;
      const len = line.length + 1;
      totalChars += len;
      if (currentDay) {
        datedChars += len;
        dayChars[currentDay] = (dayChars[currentDay] || 0) + len;
      }
    }
  }

  const total = Math.floor(totalChars / 3);
  const history = {};
  let sumDated = 0;
  for (const [day, chars] of Object.entries(dayChars)) {
    const dayTokens = Math.floor(chars / 3);
    if (dayTokens <= 0) continue;
    sumDated += dayTokens;
    history[day] = { aider: formatTokens(dayTokens) };
  }
  return {
    aider: formatTokens(total),
    history,
    historyComplete: total > 0 && datedChars === totalChars && sumDated > 0,
  };
}

async function scanStep(label, fn) {
  const startedAt = Date.now();
  console.log(`Scanning ${label}...`);
  const result = await fn();
  console.log(`  ✓ ${label} finished in ${((Date.now() - startedAt) / 1000).toFixed(1)}s.`);
  return result;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
function parseCliArgs(argv) {
  let token = '';
  let host = 'https://www.tsalon.tech';
  let dryRun = false;
  let printJson = false;
  let scheduledRun = false;
  let force = false;
  let join = false;
  let sync = false;
  let newProfile = false;
  let name = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run' || arg === '--local') dryRun = true;
    else if (arg === '--json') printJson = true;
    else if (arg === '--scheduled-run') scheduledRun = true;
    else if (arg === '--force') force = true;
    else if (arg === '--join') join = true;
    else if (arg === '--sync') sync = true;
    else if (arg === '--new-profile') newProfile = true;
    else if (arg.startsWith('--token=')) token = arg.slice('--token='.length);
    else if (arg === '--token' && i + 1 < argv.length) token = argv[++i];
    else if (arg.startsWith('--host=')) host = arg.slice('--host='.length);
    else if (arg === '--host' && i + 1 < argv.length) host = argv[++i];
    else if (arg.startsWith('--name=')) name = arg.slice('--name='.length);
    else if (arg === '--name' && i + 1 < argv.length) name = argv[++i];
  }
  return { token, host, dryRun, printJson, scheduledRun, force, join, sync, newProfile, name };
}

function summarizeRecentDays(history, days = 7, offset = 0) {
  const now = Date.now();
  const windowDays = new Set();
  for (let i = offset; i < offset + days; i++) {
    const d = new Date(now - i * 86_400_000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
    windowDays.add(d);
  }
  let total = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  const activeDates = new Set();
  const byTool = {};
  for (const [dateStr, tools] of Object.entries(history || {})) {
    if (!windowDays.has(dateStr) || !tools || typeof tools !== 'object') continue;
    let daySum = 0;
    for (const [tool, stats] of Object.entries(tools)) {
      const t = Number(stats?.raw_total ?? stats?.total) || 0;
      if (t <= 0) continue;
      daySum += t;
      total += t;
      cacheRead += Number(stats?.cache_read) || 0;
      cacheWrite += Number(stats?.cache_write) || 0;
      byTool[tool] = (byTool[tool] || 0) + t;
    }
    if (daySum > 0) activeDates.add(dateStr);
  }
  const norm = Math.max(0, total - cacheRead - cacheWrite);
  const topTool = Object.entries(byTool).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';
  return { total, norm, cacheRead, activeDays: activeDates.size, topTool, byTool };
}

async function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  let { token } = cli;
  const { host, dryRun, printJson, scheduledRun, force, join, sync, newProfile, name } = cli;

  if (typeof globalThis.fetch !== 'function') {
    console.error(`❌ Error: Node.js 18+ is required (detected ${process.version}). Please upgrade Node.js and retry.`);
    process.exit(1);
  }

  const home = os.homedir();
  if (!dryRun && !token) {
    if (join) {
      try {
        const cred = await resolveOrCreateGuestCredential({ home, host, name, forceNew: newProfile });
        token = cred.uploadToken;
        if (cred.reused) {
          console.log(`✓ Reusing saved TokenRank profile "${cred.name}" (from ~/.tsalon/credentials.json).`);
        } else {
          console.log(`✓ Created TokenRank profile "${cred.name}" (credentials saved privately to ~/.tsalon/credentials.json).`);
        }
      } catch (err) {
        console.error(`❌ Error: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      }
    } else if (sync) {
      const saved = readSavedCredential(home, host);
      if (!saved) {
        console.error('❌ Error: No saved TokenRank profile found in ~/.tsalon/credentials.json. Run with --join --name="YourName" first.');
        process.exit(1);
      }
      token = saved.uploadToken;
      console.log(`✓ Using saved TokenRank profile "${saved.name}".`);
    } else {
      const saved = readSavedCredential(home, host);
      if (saved) {
        token = saved.uploadToken;
        console.log(`✓ Using saved TokenRank profile "${saved.name}".`);
      } else {
        console.error('❌ Error: --token is required (or pass --dry-run for local checkup, or --join --name="YourName" to join without login).');
        process.exit(1);
      }
    }
  }

  console.log(`🚀 [T Salon Token Agent v${AGENT_VERSION}] Starting extraction...`);

  const results = {};
  const history = {};

  results.cursor = await scanStep('Cursor', () => getCursorTokens(home));
  if (results.cursor?._history && Object.keys(results.cursor._history).length > 0) {
    mergeHistory(history, results.cursor._history);
  }

  const codexData = await scanStep('Codex / CodexManager', () => getCodexTokens(home));
  results.codex = codexData.codex;
  results.codex_proxy = codexData.codex_proxy;
  if (codexData.history) mergeHistory(history, codexData.history);

  const claudeData = await scanStep('Claude Code', () => getClaudeTokens(home));
  results.claude = claudeData.claude;
  if (claudeData.history) mergeHistory(history, claudeData.history);

  const geminiData = await scanStep('Gemini CLI', () => getGeminiCliTokens(home));
  results.gemini = geminiData.gemini;
  if (geminiData.history) mergeHistory(history, geminiData.history);

  const opencodeData = await scanStep('OpenCode', () => getOpenCodeTokens(home));
  results.opencode = opencodeData.opencode;
  if (opencodeData.history) mergeHistory(history, opencodeData.history);

  results.windsurf = await scanStep('Windsurf', () => getWindsurfTokens(home));

  const copilotData = await scanStep('GitHub Copilot', () => getCopilotTokens(home));
  results.copilot = copilotData.copilot;
  if (copilotData.history) mergeHistory(history, copilotData.history);

  const aiderData = await scanStep('Aider', () => getAiderTokens(home));
  results.aider = aiderData.aider;
  if (aiderData.history) mergeHistory(history, aiderData.history);

  results.cherry = await scanStep('Cherry Studio', () => scanGenericApp(home, ['cherry-studio', 'CherryStudio']));
  results.kimi = await scanStep('Kimi', () => scanGenericExtension(home, ['kimi', 'moonshot']));
  const antigravityData = await scanStep('Antigravity', () => getAntigravityTokens(home));
  results.antigravity = antigravityData.antigravity;
  if (antigravityData.history) mergeHistory(history, antigravityData.history);
  results.openclaw = await scanStep('OpenClaw', () => scanAgentLogs(home, '.openclaw'));
  results.hermes = await scanStep('Hermes', () => scanAgentLogs(home, '.hermes'));
  results.qorder = await scanStep('Qoder', () => scanGenericExtension(home, ['qorder', 'lingma', 'tongyi']));
  results.workbuddy = await scanStep('WorkBuddy', () => scanWorkbuddy(home));
  if (results.workbuddy?._history && Object.keys(results.workbuddy._history).length > 0) {
    mergeHistory(history, results.workbuddy._history);
  }

  const finalTokens = {};
  for (const [k, v] of Object.entries(results)) {
    if (v && typeof v === 'object' && (v.total || 0) > 0) finalTokens[k] = v;
  }
  const totalAll = Object.values(finalTokens).reduce((a, v) => a + (v.total || 0), 0);
  finalTokens.total = totalAll;
  if (Object.keys(history).length) finalTokens.history = history;

  console.log('📊 Extracted Data:');
  for (const [k, v] of Object.entries(finalTokens)) {
    if (k === 'history' || k === 'total') continue;
    const noCache = Number.isFinite(v.norm) ? v.norm : v.total;
    const cache = (v.cache_read || 0) + (v.cache_write || 0);
    console.log(`  - ${k.charAt(0).toUpperCase() + k.slice(1)}: Total ${v.total.toLocaleString()} / No-cache ${noCache.toLocaleString()} / Cache ${cache.toLocaleString()}`);
  }
  console.log(`  => Grand Total: ${totalAll.toLocaleString()} tokens`);

  const deviceId = getOrCreateDeviceId(home);
  const accountAudit = dryRun ? null : await readOfficialCodexAudit({ token });
  const historyCompleteTools = ['codex', 'codex_proxy'];
  if (claudeData.historyComplete) historyCompleteTools.push('claude');
  if (antigravityData.historyComplete) historyCompleteTools.push('antigravity');
  if (geminiData.historyComplete) historyCompleteTools.push('gemini');
  if (opencodeData.historyComplete) historyCompleteTools.push('opencode');
  if (copilotData.historyComplete) historyCompleteTools.push('copilot');
  if (aiderData.historyComplete) historyCompleteTools.push('aider');
  if (results.cursor?._historyComplete) historyCompleteTools.push('cursor');
  if (results.workbuddy?._historyComplete) historyCompleteTools.push('workbuddy');
  const payload = {
    token: token || 'dry-run',
    device_id: deviceId,
    agent_version: AGENT_VERSION,
    history_complete_tools: historyCompleteTools,
    data: finalTokens,
  };
  if (codexData.ledger.authoritative) {
    payload.codex_ledger = {
      version: 5,
      full_sync: true,
      manifest_hash: createHash('sha256').update(codexData.ledger.records.map((record) => record.turn_key).sort().join('\n')).digest('hex'),
      records: codexData.ledger.records,
    };
  }
  if (accountAudit) payload.account_audit = accountAudit;

  if (dryRun) {
    let totalCacheRead = 0;
    const datedTools = new Set();
    for (const tools of Object.values(history)) {
      for (const [tKey, tVal] of Object.entries(tools || {})) {
        if ((Number(tVal?.raw_total ?? tVal?.total) || 0) > 0) datedTools.add(tKey);
      }
    }
    const lifetimeOnlyTools = [];
    for (const [k, v] of Object.entries(finalTokens)) {
      if (k === 'history' || k === 'total' || !v || typeof v !== 'object') continue;
      totalCacheRead += Number(v.cache_read) || 0;
      if ((Number(v.total) || 0) > 0 && !datedTools.has(k)) lifetimeOnlyTools.push(k);
    }
    const hasDatedHistory = datedTools.size > 0;
    const recent7 = summarizeRecentDays(history, 7, 0);
    const prev7 = summarizeRecentDays(history, 7, 7);
    const recentCachePct = recent7.total > 0 ? ((recent7.cacheRead / recent7.total) * 100).toFixed(1) : '0.0';
    const lifetimeCachePct = totalAll > 0 ? ((totalCacheRead / totalAll) * 100).toFixed(1) : '0.0';
    const wowLabel = prev7.total > 0
      ? `${recent7.total >= prev7.total ? '+' : ''}${(((recent7.total - prev7.total) / prev7.total) * 100).toFixed(1)}% vs prev 7d`
      : 'first tracked week';

    console.log('\n================================================');
    console.log('🧾 T SALON · LOCAL AI TOKEN RECEIPT (DRY-RUN)');
    console.log('================================================');
    if (hasDatedHistory) {
      console.log(`  Last 7 Days Total  : ${recent7.total.toLocaleString()} (${wowLabel})`);
      console.log(`  Last 7 Days Net    : ${recent7.norm.toLocaleString()} (Cache Read ${recentCachePct}%)`);
      console.log(`  Active Days (7d)   : ${recent7.activeDays} / 7  |  Top Tool: ${recent7.topTool}`);
      if (lifetimeOnlyTools.length > 0) {
        console.log(`  Lifetime-Only Tools: ${lifetimeOnlyTools.join(', ')} (included in All-Time below)`);
      }
    } else if (totalAll > 0) {
      console.log(`  Last 7 Days Total  : N/A (detected tools report lifetime totals only)`);
      console.log(`  Lifetime-Only Tools: ${lifetimeOnlyTools.join(', ')}`);
    } else {
      console.log('  Last 7 Days Total  : 0 (no local AI coding logs detected yet)');
    }
    const savedCred = readSavedCredential(home, host);
    console.log('------------------------------------------------');
    console.log(`  All-Time Scanned   : ${totalAll.toLocaleString()} (Cache Read ${lifetimeCachePct}%)`);
    if (savedCred?.name) {
      console.log(`  TokenRank Profile  : ${savedCred.name} (already joined; re-sync anytime with --sync)`);
    } else {
      console.log('  TokenRank Profile  : Not joined yet (zero-login join: --join --name="<nickname>")');
    }
    console.log('------------------------------------------------');
    console.log('  🔒 Local-only checkup complete. Nothing was uploaded or installed.');
    console.log(`  👉 Join the leaderboard (no GitHub login required): ${host.replace(/\/$/, '')}/tokenrank/connect/`);
    console.log('================================================\n');
    if (printJson) {
      const safePayload = { ...payload };
      if (!token) delete safePayload.token;
      console.log(JSON.stringify(safePayload, null, 2));
    }
    return;
  }

  const todayBeijing = beijingDateStr(new Date().toISOString());
  const destKey = createHash('sha256').update(`${host.replace(/\/$/, '')}|${token}`).digest('hex').slice(0, 16);
  const contentFingerprint = computeContentFingerprint(payload);
  const allSyncState = readSyncState(home);
  const prevSync = (allSyncState.destinations && typeof allSyncState.destinations === 'object'
    ? allSyncState.destinations[destKey]
    : (allSyncState.destKey === destKey ? allSyncState : null)) || {};
  const saveDestinationState = (nextDestState, cooldownUntil = 0) => {
    const destinations = {
      ...(allSyncState.destinations && typeof allSyncState.destinations === 'object' ? allSyncState.destinations : {}),
      [destKey]: nextDestState,
    };
    writeSyncState(home, { version: 2, destinations }, scheduledRun ? cooldownUntil : 0);
  };

  if (scheduledRun && !force && prevSync.payloadHash === contentFingerprint && prevSync.lastSuccessDay === todayBeijing) {
    console.log('⏭️ No new token usage since last sync today; skipping upload (0 network requests).');
    saveDestinationState(prevSync, Math.floor(Date.now() / 1000) + SCHEDULED_COOLDOWN_SECONDS);
    return;
  }

  try {
    const result = await sendUploadPayload(host, payload, globalThis.fetch, message => console.log(message));
    let queuedRepair = false;
    try {
      queuedRepair = Boolean(await queueScheduleUpgrade(result, { home, host, token }));
      if (queuedRepair) {
        console.log('Scheduler repair queued; future uploads will run at login + twice daily (09:17 and 21:17).');
      }
    } catch (error) {
      console.log(`Could not queue scheduler repair; the server-side upload guard remains active: ${error}`);
    }
    const nowEpoch = Math.floor(Date.now() / 1000);
    if (result?.skipped) {
      console.log(`⏭️ Upload skipped: ${result.message || result.code || 'No data was written'}`);
      const retryAfter = Math.max(300, Math.min(Number(result.retry_after_seconds) || SCHEDULED_COOLDOWN_SECONDS, 12 * 3600));
      saveDestinationState(
        { ...prevSync, lastSkippedAt: new Date().toISOString(), lastSkipCode: result.code || null },
        queuedRepair ? 0 : nowEpoch + retryAfter,
      );
    } else if (result && result.success) {
      console.log('✅ Successfully uploaded token data to T Salon Leaderboard!');
      saveDestinationState({
        payloadHash: contentFingerprint,
        lastSuccessDay: todayBeijing,
        lastSuccessAt: new Date().toISOString(),
        userId: result.user_id || prevSync.userId || null,
      }, queuedRepair ? 0 : nowEpoch + SCHEDULED_COOLDOWN_SECONDS);
      if (result.codex) {
        console.log(`Server confirmed ${result.codex.turns} canonical Codex turns, ${result.codex.total} total tokens.`);
      }
      if (result.official_delta) {
        const delta = result.official_delta;
        console.log(`🔎 Official Codex audit: official ${Number(delta.official_lifetime_tokens || 0).toLocaleString()} / local ${Number(delta.ledger_lifetime_tokens || 0).toLocaleString()} / difference ${Number(delta.difference_tokens || 0).toLocaleString()} tokens`);
      }
      if (result.user_id) {
        console.log(`🔗 Personal dashboard: ${host.replace(/\/$/, '')}/tokenrank/user/${result.user_id}/`);
        console.log(`🏆 Leaderboard: ${host.replace(/\/$/, '')}/tokenrank/`);
      }
    } else {
      const errMsg = result?.message || result?.error?.message || (result?.status ? `HTTP ${result.status}` : 'unknown error');
      console.log(`❌ Upload failed: ${errMsg}`);
      process.exitCode = 1;
    }
  } catch (e) {
    console.log(`❌ Failed to connect to server: ${e}`);
    process.exitCode = 1;
  }
}

if (safeRealpath(process.argv[1] || '') === safeRealpath(__filename)) {
  main().catch((e) => {
    console.error('Fatal error:', e);
    process.exit(1);
  });
}

export { AGENT_VERSION, computeContentFingerprint, getAiderTokens, getAntigravityTokens, getClaudeTokens, getCodexTokens, getCopilotTokens, getCursorTokens, getGeminiCliTokens, getOpenCodeTokens, getOrCreateDeviceId, getWindsurfTokens, hasInstalledScheduler, mergeHistory, needsScheduleUpgrade, parseCliArgs, queueScheduleUpgrade, readSavedCredential, resolveOrCreateGuestCredential, scanWorkbuddy, summarizeRecentDays, usageDelta, usageStats, writeSavedCredential };
