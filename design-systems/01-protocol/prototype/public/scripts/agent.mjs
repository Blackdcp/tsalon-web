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
import { sendUploadPayload, normalizeCodexUsage, normalizeCachedModelId, readOfficialCodexAudit, readTsalonConfig, resolveCodexRoots, scanCodexLedger } from './codex-ledger.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const AGENT_VERSION = 10;
const MAX_WASM_DB_BYTES = 256 * 1024 * 1024;

function needsScheduleUpgrade(result, home = os.homedir()) {
  const version = Number(result?.required_schedule_version) || 0;
  if (version < 1) return false;
  try {
    return fs.readFileSync(path.join(home, '.tsalon', `schedule-v${version}`), 'utf8').trim() !== String(version);
  } catch {
    return true;
  }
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
      for (const key of TOKEN_COUNTER_KEYS) {
        target[date][tool][key] += Number(raw?.[key]) || 0;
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
function resolveCursorDbPaths(home) {
  const config = readTsalonConfig(home);
  const candidates = [
    path.join(home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb'),
    path.join(home, '.config', 'Cursor', 'User', 'globalStorage', 'state.vscdb'),
    ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'Cursor', 'User', 'globalStorage', 'state.vscdb')] : []),
  ];
  const extraDirs = [
    ...splitEnvPathList(process.env.TSALON_CURSOR_DIRS),
    ...(Array.isArray(config.cursorDirs) ? config.cursorDirs : []),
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

async function getCursorTokens(home) {
  const dbPaths = resolveCursorDbPaths(home);
  let tokens = 0;
  for (const p of dbPaths) {
    try {
      const rows = await queryRows(p, "SELECT value FROM ItemTable WHERE key LIKE '%chat%' OR key LIKE '%history%'");
      for (const row of rows) {
        if (row[0]) tokens += Math.floor(String(row[0]).length / 3);
      }
    } catch {}
    // Cursor 0.45+ moved chat & composer messages from ItemTable to cursorDiskKV
    // under `bubbleId:*` and `composerData:*`. Sum lengths directly inside SQLite
    // to keep memory O(1) even on multi-hundred-MB state.vscdb files.
    try {
      const kvRows = await queryRows(
        p,
        "SELECT COALESCE(SUM(LENGTH(value)), 0) FROM cursorDiskKV WHERE key LIKE 'bubbleId:%' OR key LIKE 'composerData:%'",
      );
      const kvBytes = Number(kvRows?.[0]?.[0]) || 0;
      if (kvBytes > 0) tokens += Math.floor(kvBytes / 3);
    } catch {}
  }
  return formatTokens(tokens);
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
function getClaudeTokens(home) {
  const config = readTsalonConfig(home);
  const claudeRoots = uniqueResolvedDirs([
    path.join(home, '.claude'),
    ...(process.env.CLAUDE_CONFIG_DIR ? [process.env.CLAUDE_CONFIG_DIR] : []),
    ...splitEnvPathList(process.env.TSALON_CLAUDE_DIRS),
    ...(Array.isArray(config.claudeDirs) ? config.claudeDirs : []),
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

  const dayMap = {}; // dateStr -> {total,raw_total,in,out,cache_read,cache_write,modelCounts,idHashes}
  const globalModelTotals = {}; // model -> { total, norm, in, out, cache_read, cache_write }
  const globalIdHashes = [];
  let jsonlTotal = 0;

  for (const turn of globalTurnsByKey.values()) {
    if (!turn.date) continue;
    if (!dayMap[turn.date]) {
      dayMap[turn.date] = {
        total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0,
        modelCounts: {}, idHashes: [],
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
    for (const fld of readProtoFields(dataBuf)) {
      if (fld.f === 1 && fld.wire === 2) f1Buf = fld.buf;
      else if (fld.f === 2 && fld.wire === 2) f2Buf = fld.buf;
    }
    if (!f1Buf) continue;
    const f4 = readProtoFields(f1Buf).find((x) => x.f === 4 && x.wire === 2);
    if (!f4) continue;
    const usageFields = readProtoFields(f4.buf);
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
    parsedGens.push({ reqHash, netIn, out, cacheRead, firstStep });
  }
  return { parsedGens, neededSteps };
}

async function parseAntigravityConversationDb(dbPath, fileStat) {
  const entries = [];
  const ns = await getNodeSqlite();
  const fallbackMtimeDay = beijingDateStr(new Date(fileStat.mtimeMs).toISOString());
  const dbNameHash = sha256Hex(path.basename(dbPath)).slice(0, 12);

  if (ns && ns.DatabaseSync) {
    let db;
    try {
      db = new ns.DatabaseSync(dbPath, { readOnly: true });
      let convDay = null;
      try {
        const tmb = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 1').get();
        convDay = extractAntigravityConvDay(tmb?.data);
      } catch {}
      if (!convDay) convDay = fallbackMtimeDay;

      let genRows = [];
      try {
        genRows = db.prepare('SELECT idx, data FROM gen_metadata').all();
      } catch {
        db.close();
        return entries;
      }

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
        entries.push([g.reqHash, day, g.netIn, g.out, g.cacheRead]);
      }
      db.close();
      return entries;
    } catch {
      try { db?.close(); } catch {}
    }
  }

  // Fallback for Node < 22.5 without built-in node:sqlite: read via sql.js (WASM)
  if ((fileStat?.size || 0) > MAX_WASM_DB_BYTES) return entries;
  const tmp = path.join(os.tmpdir(), `tsalon-ag-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  try {
    fs.copyFileSync(dbPath, tmp);
  } catch {
    return entries;
  }
  let wasmDb;
  try {
    const SQL = await getSQL();
    wasmDb = new SQL.Database(fs.readFileSync(tmp));
    let convDay = null;
    try {
      const tmbRes = wasmDb.exec('SELECT data FROM trajectory_metadata_blob LIMIT 1');
      convDay = extractAntigravityConvDay(tmbRes?.[0]?.values?.[0]?.[0]);
    } catch {}
    if (!convDay) convDay = fallbackMtimeDay;

    let genRes;
    try {
      genRes = wasmDb.exec('SELECT idx, data FROM gen_metadata');
    } catch {
      return entries;
    }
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
      entries.push([g.reqHash, day, g.netIn, g.out, g.cacheRead]);
    }
  } catch {
    // ignore invalid/locked DB
  } finally {
    try { wasmDb?.close(); } catch {}
    try { fs.unlinkSync(tmp); } catch {}
  }
  return entries;
}

async function getAntigravityTokens(home) {
  const config = readTsalonConfig(home);
  const roots = uniqueResolvedDirs([
    path.join(home, '.gemini', 'antigravity'),
    ...(process.env.ANTIGRAVITY_HOME ? [process.env.ANTIGRAVITY_HOME] : []),
    ...splitEnvPathList(process.env.TSALON_ANTIGRAVITY_DIRS),
    ...(Array.isArray(config.antigravityDirs) ? config.antigravityDirs : []),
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
  const cachePath = path.join(cacheDir, 'antigravity-cache-v1.json');
  let cachedFiles = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (parsed?.version === 1 && parsed.files && typeof parsed.files === 'object') {
      cachedFiles = parsed.files;
    }
  } catch {}

  const nextCachedFiles = {};
  const dedupedCalls = new Map(); // reqHash -> { day, netIn, out, cacheRead }
  let parsedDbCount = 0;

  for (const dbPath of dbFiles) {
    let stat;
    try { stat = fs.statSync(dbPath); } catch { continue; }
    const cacheKey = sha256Hex(`ag-db-v1|${safeRealpath(dbPath)}`);
    const cached = cachedFiles[cacheKey];
    let entries;
    if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && Array.isArray(cached.entries)) {
      entries = cached.entries;
      nextCachedFiles[cacheKey] = cached;
    } else {
      entries = await parseAntigravityConversationDb(dbPath, stat);
      parsedDbCount++;
      nextCachedFiles[cacheKey] = { size: stat.size, mtimeMs: stat.mtimeMs, entries };
    }
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length < 5) continue;
      const [reqHash, day, netIn, out, cacheRead] = entry;
      if (typeof reqHash !== 'string' || typeof day !== 'string') continue;
      if (!dedupedCalls.has(reqHash)) {
        dedupedCalls.set(reqHash, {
          day,
          netIn: Number(netIn) || 0,
          out: Number(out) || 0,
          cacheRead: Number(cacheRead) || 0,
        });
      }
    }
  }

  if (dbFiles.length > 0 && (parsedDbCount > 0 || Object.keys(nextCachedFiles).length !== Object.keys(cachedFiles).length)) {
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      const tmp = `${cachePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, files: nextCachedFiles }));
      fs.renameSync(tmp, cachePath);
    } catch {}
  }

  if (dedupedCalls.size > 0) {
    const dayMap = {};
    const allHashes = [];
    let total = 0, norm = 0, inp = 0, out = 0, cacheRead = 0;
    for (const [reqHash, call] of dedupedCalls.entries()) {
      const callIn = call.netIn + call.cacheRead;
      const callTotal = callIn + call.out;
      const callNorm = call.netIn + call.out;
      total += callTotal;
      norm += callNorm;
      inp += callIn;
      out += call.out;
      cacheRead += call.cacheRead;
      allHashes.push(reqHash);
      if (!dayMap[call.day]) {
        dayMap[call.day] = { total: 0, raw_total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0, hashes: [] };
      }
      const dm = dayMap[call.day];
      dm.total += callTotal;
      dm.raw_total += callTotal;
      dm.in += callIn;
      dm.out += call.out;
      dm.cache_read += call.cacheRead;
      dm.hashes.push(reqHash);
    }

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
          model: 'gemini-2.5-pro',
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
        model: 'gemini-2.5-pro',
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
// WorkBuddy (SQLite session_usage, WorkBuddy's own billing metric)
// ---------------------------------------------------------------------------
async function scanWorkbuddy(home) {
  const dbPaths = [path.join(home, '.workbuddy', 'workbuddy.db')];
  const appdata = process.env.APPDATA || '';
  if (appdata) dbPaths.push(path.join(appdata, 'workbuddy', 'workbuddy.db'));
  let total = 0;
  for (const dbPath of dbPaths) {
    if (!fileExists(dbPath)) continue;
    try {
      const rows = await queryRows(dbPath, 'SELECT SUM(used) FROM session_usage');
      if (rows && rows[0] && rows[0][0]) total += parseInt(rows[0][0]) || 0;
    } catch {}
  }
  return formatTokens(total);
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
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run' || arg === '--local') dryRun = true;
    else if (arg.startsWith('--token=')) token = arg.slice('--token='.length);
    else if (arg === '--token' && i + 1 < argv.length) token = argv[++i];
    else if (arg.startsWith('--host=')) host = arg.slice('--host='.length);
    else if (arg === '--host' && i + 1 < argv.length) host = argv[++i];
  }
  return { token, host, dryRun };
}

async function main() {
  const { token, host, dryRun } = parseCliArgs(process.argv.slice(2));

  if (typeof globalThis.fetch !== 'function') {
    console.error(`❌ Error: Node.js 18+ is required (detected ${process.version}). Please upgrade Node.js and retry.`);
    process.exit(1);
  }

  if (!token) {
    console.error('❌ Error: --token is required.');
    process.exit(1);
  }

  console.log(`🚀 [T Salon Token Agent v${AGENT_VERSION}] Starting extraction...`);
  const home = os.homedir();

  const results = {};
  const history = {};

  results.cursor = await scanStep('Cursor', () => getCursorTokens(home));

  const codexData = await scanStep('Codex / CodexManager', () => getCodexTokens(home));
  results.codex = codexData.codex;
  results.codex_proxy = codexData.codex_proxy;
  if (codexData.history) mergeHistory(history, codexData.history);

  const claudeData = await scanStep('Claude Code', () => getClaudeTokens(home));
  results.claude = claudeData.claude;
  if (claudeData.history) mergeHistory(history, claudeData.history);

  results.cherry = await scanStep('Cherry Studio', () => scanGenericApp(home, ['cherry-studio', 'CherryStudio']));
  results.kimi = await scanStep('Kimi', () => scanGenericExtension(home, ['kimi', 'moonshot']));
  const antigravityData = await scanStep('Antigravity', () => getAntigravityTokens(home));
  results.antigravity = antigravityData.antigravity;
  if (antigravityData.history) mergeHistory(history, antigravityData.history);
  results.openclaw = await scanStep('OpenClaw', () => scanAgentLogs(home, '.openclaw'));
  results.hermes = await scanStep('Hermes', () => scanAgentLogs(home, '.hermes'));
  results.qorder = await scanStep('Qoder', () => scanGenericExtension(home, ['qorder', 'lingma', 'tongyi']));
  results.workbuddy = await scanStep('WorkBuddy', () => scanWorkbuddy(home));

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
  const accountAudit = await readOfficialCodexAudit({ token });
  const historyCompleteTools = ['codex', 'codex_proxy'];
  if (claudeData.historyComplete) historyCompleteTools.push('claude');
  if (antigravityData.historyComplete) historyCompleteTools.push('antigravity');
  const payload = {
    token,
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
    for (const [k, v] of Object.entries(finalTokens)) {
      if (k === 'history' || k === 'total' || !v || typeof v !== 'object') continue;
      totalCacheRead += Number(v.cache_read) || 0;
    }
    const cachePct = totalAll > 0 ? ((totalCacheRead / totalAll) * 100).toFixed(1) : '0.0';
    const savedUsd = ((totalCacheRead / 1_000_000) * 2.7).toFixed(2);
    console.log('\n================================================');
    console.log('🧾 T SALON · LOCAL AI TOKEN RECEIPT (DRY-RUN)');
    console.log('================================================');
    console.log(`  Grand Total Tokens : ${totalAll.toLocaleString()}`);
    console.log(`  Prompt Cache Read  : ${totalCacheRead.toLocaleString()} (${cachePct}%)`);
    console.log(`  Est. Cache Savings : ~$${savedUsd} USD`);
    console.log('------------------------------------------------');
    console.log('  🔒 Local-only audit complete. Nothing was uploaded.');
    console.log(`  👉 Join the leaderboard & get your GitHub badge: ${host.replace(/\/$/, '')}/tokenrank/connect/`);
    console.log('================================================\n');
    console.log('🧪 DRY-RUN: not uploading. Payload:');
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  try {
    const result = await sendUploadPayload(host, payload, globalThis.fetch, message => console.log(message));
    try {
      if (await queueScheduleUpgrade(result, { home, host, token })) {
        console.log('Scheduler repair queued; future uploads will run once daily.');
      }
    } catch (error) {
      console.log(`Could not queue scheduler repair; the server-side upload guard remains active: ${error}`);
    }
    if (result?.skipped) {
      console.log(`⏭️ Upload skipped: ${result.message || result.code || 'No data was written'}`);
    } else if (result && result.success) {
      console.log('✅ Successfully uploaded token data to T Salon Leaderboard!');
      if (result.codex) {
        console.log(`Server confirmed ${result.codex.turns} canonical Codex turns, ${result.codex.total} total tokens.`);
      }
      if (result.official_delta) {
        const delta = result.official_delta;
        console.log(`🔎 Official Codex audit: official ${Number(delta.official_lifetime_tokens || 0).toLocaleString()} / local ${Number(delta.ledger_lifetime_tokens || 0).toLocaleString()} / difference ${Number(delta.difference_tokens || 0).toLocaleString()} tokens`);
      }
    } else {
      console.log(`❌ Upload failed: ${result && result.message ? result.message : 'unknown error'}`);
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

export { AGENT_VERSION, getAntigravityTokens, getClaudeTokens, getCodexTokens, getCursorTokens, getOrCreateDeviceId, mergeHistory, needsScheduleUpgrade, queueScheduleUpgrade, usageDelta, usageStats };
