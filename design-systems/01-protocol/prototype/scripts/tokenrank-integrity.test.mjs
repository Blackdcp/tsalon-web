import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import zlib from 'node:zlib';

import { AGENT_VERSION, getAiderTokens, getAntigravityTokens, getClaudeTokens, getCodexTokens, getCopilotTokens, getCursorTokens, getGeminiCliTokens, getOpenCodeTokens, getOrCreateDeviceId, getWindsurfTokens, needsScheduleUpgrade, scanWorkbuddy } from '../public/scripts/agent.mjs';
import { discoverExtraToolRoots, normalizeCachedModelId, scanCodexLedger } from '../public/scripts/codex-ledger.mjs';
import { MODEL_PRICING, normalizeModelId, priceUsage } from '../src/lib/token-pricing.mjs';
import { aggregateCanonicalTurns, aggregateRankEvents, rankBreakdowns, reconcileDeviceTurns, validateTurnRecord } from '../src/lib/tokenrank-domain.mjs';
import { readCodexLedgerTimeseries } from '../src/lib/codex-ledger.ts';
import * as kvModule from '../src/lib/kv.ts';
import { ledgerPayload, turnRecord } from './helpers/codex-fixtures.mjs';
import { FakeRedis } from './helpers/fake-redis.mjs';

function makeTempHome(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsalon-integrity-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Claude Code parses nested message.usage, dedupes streaming chunks by message.id, sums distinct turns, and buckets by Beijing date', (t) => {
  const home = makeTempHome(t);
  const projDir = path.join(home, '.claude', 'projects', 'demo-project');
  fs.mkdirSync(projDir, { recursive: true });
  const lines = [
    // Turn 1 streaming chunk 1 + final chunk (same message.id -> must dedupe, keep final)
    {
      type: 'assistant',
      timestamp: '2026-08-18T10:00:00.000Z',
      message: {
        id: 'msg_01',
        model: 'claude-sonnet-4-5-20250929',
        usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 500, cache_creation_input_tokens: 50 },
      },
    },
    {
      type: 'assistant',
      timestamp: '2026-08-18T10:00:02.000Z',
      message: {
        id: 'msg_01',
        model: 'claude-sonnet-4-5-20250929',
        usage: { input_tokens: 100, output_tokens: 80, cache_read_input_tokens: 500, cache_creation_input_tokens: 50 },
      },
    },
    // Turn 2 on next Beijing calendar day (17:00 UTC = 01:00+1 Beijing) -> must SUM & bucket onto 2026-08-19
    {
      type: 'assistant',
      timestamp: '2026-08-18T17:00:00.000Z',
      message: {
        id: 'msg_02',
        model: 'claude-opus-4-6',
        usage: { input_tokens: 200, output_tokens: 120, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100 },
      },
    },
    // Session summary `result` line must NOT double-count already-counted turns
    {
      type: 'result',
      timestamp: '2026-08-18T17:05:00.000Z',
      usage: { input_tokens: 300, output_tokens: 200, cache_read_input_tokens: 1500, cache_creation_input_tokens: 150 },
    },
  ];
  fs.writeFileSync(path.join(projDir, 'session-1.jsonl'), lines.map(JSON.stringify).join('\n'));

  const result = getClaudeTokens(home);
  // Turn 1: 100 + 500 + 50 + 80 = 730; Turn 2: 200 + 1000 + 100 + 120 = 1420; Total = 2150
  assert.equal(result.claude.total, 2150);
  assert.equal(result.claude.in, 1950); // inclusive input = 300 net + 1500 cache_read + 150 cache_write
  assert.equal(result.claude.out, 200);
  assert.equal(result.claude.cache_read, 1500);
  assert.equal(result.claude.cache_write, 150);
  assert.equal(result.claude.model, 'claude-opus-4-6');
  assert.equal(result.historyComplete, true);
  assert.equal(result.history['2026-08-18'].claude.total, 730);
  assert.equal(result.history['2026-08-18'].claude.model, 'claude-sonnet-4-5');
  assert.equal(result.history['2026-08-19'].claude.total, 1420);
  assert.equal(result.history['2026-08-19'].claude.model, 'claude-opus-4-6');
});

test('Claude Code preserves .claude.json lifetime total while still syncing pruned daily jsonl history and preserving older server dates', async (t) => {
  const home = makeTempHome(t);
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({
    projects: {
      '/repo': {
        lastTotalInputTokens: 1000,
        lastTotalOutputTokens: 200,
        lastTotalCacheReadInputTokens: 8000,
        lastTotalCacheCreationInputTokens: 800,
      },
    },
  }));
  const projDir = path.join(home, '.claude', 'projects', 'repo');
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(path.join(projDir, 'recent.jsonl'), JSON.stringify({
    type: 'assistant',
    timestamp: '2026-08-18T10:00:00.000Z',
    message: { id: 'm1', model: 'claude-sonnet-4-5', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 50, cache_creation_input_tokens: 0 } },
  }));

  const result = getClaudeTokens(home);
  assert.equal(result.historyComplete, true);
  assert.equal(result.claude.total, 10000);
  assert.equal(result.claude.in + result.claude.out, result.claude.total);
  assert.equal(result.claude.cache_read, 8000);
  assert.equal(result.claude.cache_write, 800);
  assert.equal(result.claude.model, 'claude-sonnet-4-5');
  assert.equal(result.history['2026-08-18'].claude.total, 65);

  // Server upsert must preserve older pruned dates (2026-07-01) while writing recent dates (2026-08-18)
  const redis = new FakeRedis();
  await kvModule.updateTokenUsageWithRedis(redis, 'u-pruned-claude', 'Pruned Claude', '', {
    claude: result.claude,
  }, 'dev-1', {
    historyData: {
      '2026-07-01': { claude: { total: 4000, raw_total: 4000, in: 3800, out: 200, cache_read: 3000, cache_write: 0, model: 'claude-sonnet-4-5' } },
    },
    historyCompleteTools: ['claude'],
  });
  await kvModule.updateTokenUsageWithRedis(redis, 'u-pruned-claude', 'Pruned Claude', '', {
    claude: result.claude,
  }, 'dev-1', {
    historyData: result.history,
    historyCompleteTools: ['codex', 'codex_proxy', 'claude'],
  });
  const olderEvents = (await readCodexLedgerTimeseries(redis, 'u-pruned-claude', '2026-07-01')).map(JSON.parse);
  const recentEvents = (await readCodexLedgerTimeseries(redis, 'u-pruned-claude', '2026-08-18')).map(JSON.parse);
  assert.equal(aggregateRankEvents(olderEvents).tokens.claude.total, 4000);
  assert.equal(aggregateRankEvents(recentEvents).tokens.claude.total, 65);
  const profile = await kvModule.getUserRankDataWithRedis(redis, 'u-pruned-claude');
  assert.equal(profile.tokens.claude.total, 10000);
});

test('unknown models use MODEL_PRICING.default ($1/$4) while known modern coding models normalize safely', () => {
  assert.deepEqual(normalizeModelId('gpt-5.3-codex'), { id: 'gpt-5.3-codex', estimated: false });
  assert.deepEqual(normalizeModelId('openai/gpt-5.4-preview'), { id: 'gpt-5.4', estimated: false });
  assert.deepEqual(normalizeModelId('claude-sonnet-4-5-20250929'), { id: 'claude-sonnet-4-5', estimated: false });
  assert.deepEqual(normalizeModelId('o3-2025-04-16'), { id: 'o3', estimated: false });
  assert.deepEqual(normalizeModelId('deepseek-reasoner'), { id: 'deepseek-reasoner', estimated: false });
  // Unsafe / private strings must still collapse to unknown
  assert.deepEqual(normalizeModelId('vendor/not-a-real-model'), { id: 'unknown', estimated: true });
  assert.deepEqual(normalizeModelId('customer-secret-project'), { id: 'unknown', estimated: true });

  const unknownPrice = priceUsage('vendor/not-a-real-model', {
    base: { net_new_input: 1_000_000, cache_read: 0, cache_write: 0, output: 1_000_000 },
    long: { net_new_input: 0, cache_read: 0, cache_write: 0, output: 0 },
  });
  assert.equal(unknownPrice.usd, MODEL_PRICING.default.input + MODEL_PRICING.default.output);
  assert.equal(unknownPrice.estimated, true);
});

test('Codex ledger preserves model across model-less turn_context and falls back to last valid date on dateless token_count', async (t) => {
  const home = makeTempHome(t);
  const dir = path.join(home, '.codex', 'sessions', '2026', '12', '10');
  fs.mkdirSync(dir, { recursive: true });
  const rows = [
    { type: 'session_meta', timestamp: '2026-12-10T01:00:00.000Z', payload: { id: 'sess-resilient' } },
    { type: 'turn_context', timestamp: '2026-12-10T01:00:01.000Z', payload: { turn_id: 'turn-1', model: 'gpt-5.3-codex' } },
    // Subsequent turn_context omits `model` — must NOT wipe model back to unknown
    { type: 'turn_context', timestamp: '2026-12-10T01:00:02.000Z', payload: { turn_id: 'turn-1' } },
    // Missing timestamp on token_count — must fall back to lastValidDay so validDaily passes!
    { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1000, output_tokens: 100, cached_input_tokens: 800 } } } },
  ];
  fs.writeFileSync(path.join(dir, 'rollout.jsonl'), rows.map(JSON.stringify).join('\n'));

  const scan = await scanCodexLedger(home);
  assert.equal(scan.records.length, 1);
  assert.equal(scan.records[0].model, 'gpt-5.3-codex');
  assert.equal(scan.records[0].total, 1100);
  assert.equal(scan.records[0].daily['2026-12-10'].total, 1100);
  assert.notEqual(validateTurnRecord(scan.records[0]), null);
});

test('OpenCodex uses Beijing date bucketing and raw_total consistency', async (t) => {
  const home = makeTempHome(t);
  const ocDir = path.join(home, '.opencodex');
  fs.mkdirSync(ocDir, { recursive: true });
  // 2026-08-18T17:00:00Z is 2026-08-19 01:00 Beijing time
  fs.writeFileSync(path.join(ocDir, 'usage.jsonl'), JSON.stringify({
    timestamp: Date.parse('2026-08-18T17:00:00.000Z'),
    usage: { totalTokens: 1000, inputTokens: 900, outputTokens: 100, cachedInputTokens: 700 },
  }) + '\n');

  const res = await getCodexTokens(home);
  assert.equal(res.codex_proxy.total, 1000);
  assert.equal(res.codex_proxy.raw_total, 1000);
  assert.equal(res.history['2026-08-19'].codex_proxy.total, 1000);
  assert.equal(res.history['2026-08-18'], undefined);
});

test('kv multi-device aggregation preserves real model breakdown for non-Codex tools', async () => {
  const redis = new FakeRedis();
  await kvModule.updateTokenUsageWithRedis(redis, 'u-claude', 'Claude Dev', '', {
    claude: { total: 1_000_000, raw_total: 1_000_000, in: 900_000, out: 100_000, cache_read: 800_000, cache_write: 0, model: 'claude-sonnet-4-5' },
  }, 'mac', {
    historyData: {
      '2026-12-10': {
        claude: { total: 1_000_000, raw_total: 1_000_000, in: 900_000, out: 100_000, cache_read: 800_000, cache_write: 0, model: 'claude-sonnet-4-5' },
      },
    },
    historyCompleteTools: ['claude'],
  });

  const profile = await kvModule.getUserRankDataWithRedis(redis, 'u-claude');
  assert.equal(profile.tokens.claude.model, 'claude-sonnet-4-5');
  assert.equal(profile.tokens.claude.models['claude-sonnet-4-5'].total, 1_000_000);
});

// --- Protobuf test encoding helpers for Antigravity synthetic SQLite DBs ---
function encodeVarint(value) {
  const bytes = [];
  let v = BigInt(value);
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

function encodeVarintField(fieldNum, value) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 0), encodeVarint(value)]);
}

function encodeBytesField(fieldNum, buf) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 2), encodeVarint(buf.length), buf]);
}

test('GPT-6, GPT-5.5, codex-auto-review, Claude 4.8, and DeepSeek V4 normalize and price cleanly', () => {
  for (const [raw, expectedId] of [
    ['gpt-6.3-astra', 'gpt-6.3-astra'],
    ['openai/gpt-6.2-sol-high', 'gpt-6.2-sol'],
    ['gpt-6-astra', 'gpt-6-astra'],
    ['gpt-5.5', 'gpt-5.5'],
    ['gpt-5.4-mini', 'gpt-5.4-mini'],
    ['codex-auto-review', 'codex-auto-review'],
    ['claude-opus-4-8-20261201', 'claude-opus-4-8'],
    ['deepseek-v4-pro', 'deepseek-v4-pro'],
  ]) {
    const normalized = normalizeModelId(raw);
    assert.equal(normalized.id, expectedId, raw);
    assert.equal(normalized.estimated, false, raw);
    const priced = priceUsage(raw, {
      base: { net_new_input: 1_000_000, cache_read: 0, cache_write: 0, output: 1_000_000 },
      long: { net_new_input: 0, cache_read: 0, cache_write: 0, output: 0 },
    });
    assert.ok(priced.usd > 0, raw);
  }
});

test('reconcileDeviceTurns ranks higher total over metadata completeness and supersedes sqlite_fallback with real JSONL', () => {
  const bigUnknown = turnRecord('conflict-turn', 10_000_000, { model: 'unknown' });
  const tinyKnown = turnRecord('conflict-turn', 10_000, { model: 'gpt-6.2-sol' });

  let turns = reconcileDeviceTurns({}, 'dev-a', [tinyKnown]);
  turns = reconcileDeviceTurns(turns, 'dev-b', [bigUnknown]);
  assert.equal(turns[bigUnknown.turn_key].record.total, 10_000_000);

  // Session-level dedup: sqlite_fallback is accepted when no real JSONL exists,
  // then automatically superseded once real JSONL turns for the same session arrive.
  const fallback = {
    ...turnRecord('fb-turn', 500_000, { session_key: bigUnknown.session_key }),
    source_kind: 'sqlite_fallback',
  };
  let fbTurns = reconcileDeviceTurns({}, 'dev-a', [fallback]);
  assert.equal(aggregateCanonicalTurns(fbTurns).lifetime.total, 500_000);

  const realTurn = turnRecord('real-turn', 480_000, { session_key: bigUnknown.session_key });
  fbTurns = reconcileDeviceTurns(fbTurns, 'dev-b', [realTurn]);
  assert.equal(Object.keys(fbTurns).length, 1);
  assert.equal(aggregateCanonicalTurns(fbTurns).lifetime.total, 480_000);

  // Pre-migration sqlite_fallback stored by an older server (stripped source_kind
  // + unknown model) must still upgrade to its canonical model on next sync.
  const preMigrationFallback = turnRecord('legacy-fb-turn', 500_000, { model: 'unknown' });
  let upgraded = reconcileDeviceTurns({}, 'dev-a', [preMigrationFallback]);
  assert.equal(upgraded[preMigrationFallback.turn_key].record.model, 'unknown');
  upgraded = reconcileDeviceTurns(upgraded, 'dev-a', [{
    ...preMigrationFallback,
    model: 'gpt-6-astra',
    source_kind: 'sqlite_fallback',
  }]);
  assert.equal(upgraded[preMigrationFallback.turn_key].record.model, 'gpt-6-astra');
  assert.equal(upgraded[preMigrationFallback.turn_key].record.source_kind, 'sqlite_fallback');
});

test('Codex scanner supports config.json extra drives, .jsonl.zst, dangling symlinks, and fork-safe state_5.sqlite recovery', async (t) => {
  const home = makeTempHome(t);
  const extraDrive = makeTempHome(t);
  fs.mkdirSync(path.join(home, '.tsalon'), { recursive: true });
  fs.writeFileSync(path.join(home, '.tsalon', 'config.json'), JSON.stringify({
    codexDirs: [extraDrive],
  }));

  // 1. Live JSONL on extra drive (not C:\Users\...)
  const extraDayDir = path.join(extraDrive, 'sessions', '2026', '12', '10');
  fs.mkdirSync(extraDayDir, { recursive: true });
  const liveRows = [
    { type: 'session_meta', timestamp: '2026-12-10T01:00:00.000Z', payload: { id: 'live-sess-1' } },
    { type: 'turn_context', timestamp: '2026-12-10T01:00:01.000Z', payload: { turn_id: 'turn-1', model: 'gpt-6.2-sol' } },
    { type: 'event_msg', timestamp: '2026-12-10T01:05:00.000Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 950_000, output_tokens: 50_000, cached_input_tokens: 900_000 } } } },
  ];
  const liveFile = path.join(extraDayDir, 'rollout-live.jsonl');
  fs.writeFileSync(liveFile, liveRows.map(JSON.stringify).join('\n'));

  // 2. Compressed .jsonl.zst rollout (if Node runtime supports zstd)
  let expectedZst = 0;
  if (typeof zlib.zstdCompressSync === 'function') {
    const zstRows = [
      { type: 'session_meta', timestamp: '2026-07-07T02:00:00.000Z', payload: { id: 'zst-sess-1' } },
      { type: 'turn_context', timestamp: '2026-07-07T02:00:01.000Z', payload: { turn_id: 'zst-turn-1', model: 'gpt-5.6-sol' } },
      { type: 'event_msg', timestamp: '2026-07-07T02:05:00.000Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 180_000, output_tokens: 20_000, cached_input_tokens: 150_000 } } } },
    ];
    const zstDir = path.join(home, '.codex', 'sessions', '2026', '07', '07');
    fs.mkdirSync(zstDir, { recursive: true });
    fs.writeFileSync(path.join(zstDir, 'rollout-old.jsonl.zst'), zlib.zstdCompressSync(Buffer.from(zstRows.map(JSON.stringify).join('\n'))));
    expectedZst = 200_000;
  }

  // 3. Dangling symlink inside ~/.codex/sessions must NOT poison authoritative flag
  const primarySessions = path.join(home, '.codex', 'sessions', '2026');
  fs.mkdirSync(primarySessions, { recursive: true });
  try {
    fs.symlinkSync(path.join(extraDrive, 'nonexistent-target'), path.join(primarySessions, '08'), 'junction');
  } catch { /* ignore if OS disallows symlink */ }

  // 4. state_5.sqlite with:
  //   - live-sess-1 (already on disk -> must NOT double-count)
  //   - pruned-root (deleted JSONL, spanning 2 days -> MUST recover)
  //   - legacy-fork-child (history_mode='legacy' child with 4B parent copy -> MUST SKIP!)
  //   - paginated-child (history_mode='paginated' independent subagent -> MUST recover)
  const dbPath = path.join(home, '.codex', 'state_5.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE threads (
      id TEXT PRIMARY KEY,
      rollout_path TEXT,
      created_at INTEGER,
      updated_at INTEGER,
      tokens_used INTEGER,
      model TEXT,
      cli_version TEXT,
      history_mode TEXT
    );
    CREATE TABLE thread_spawn_edges (
      parent_thread_id TEXT,
      child_thread_id TEXT
    );
  `);
  const insThread = db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const insEdge = db.prepare('INSERT INTO thread_spawn_edges VALUES (?, ?)');
  const tsNov1 = Math.floor(Date.parse('2026-11-01T04:00:00Z') / 1000);
  const tsNov2 = Math.floor(Date.parse('2026-11-02T04:00:00Z') / 1000);
  insThread.run('live-sess-1', liveFile, tsNov1, tsNov1, 1_000_000, 'gpt-6.2-sol', '0.174.0', 'paginated');
  insThread.run('pruned-root', path.join(home, '.codex', 'sessions', 'deleted-root.jsonl'), tsNov1, tsNov2, 2_000_000, 'gpt-6-astra', '0.165.0', 'paginated');
  insThread.run('legacy-fork-child', path.join(home, '.codex', 'sessions', 'deleted-fork.jsonl'), tsNov1, tsNov1, 4_000_000_000, 'gpt-5.6-sol', '0.150.1', 'legacy');
  insThread.run('paginated-child', path.join(home, '.codex', 'sessions', 'deleted-sub.jsonl'), tsNov2, tsNov2, 500_000, 'gpt-6.1-sol', '0.170.0', 'paginated');
  insEdge.run('pruned-root', 'legacy-fork-child');
  insEdge.run('pruned-root', 'paginated-child');
  db.close();

  const scan = await scanCodexLedger(home);
  assert.equal(scan.authoritative, true);
  assert.equal(scan.sqliteRecovered.threads, 2);
  assert.equal(scan.sqliteRecovered.total, 2_500_000);
  assert.equal(scan.summary.total, 1_000_000 + expectedZst + 2_500_000);
  for (const record of scan.records) {
    assert.notEqual(validateTurnRecord(record), null, 'every live + recovered record must pass strict validation');
  }
  const liveRec = scan.records.find((r) => r.total === 1_000_000);
  assert.equal(liveRec.model, 'gpt-6.2-sol');
  const recoveredRoot = scan.records.find((r) => r.total === 2_000_000);
  assert.equal(recoveredRoot.source_kind, 'sqlite_fallback');
  assert.equal(recoveredRoot.model, 'gpt-6-astra');
  assert.deepEqual(Object.keys(recoveredRoot.daily).sort(), ['2026-11-01', '2026-11-02']);
});

test('Antigravity parser extracts exact protobuf counters, dedupes request_id across DBs, buckets Beijing dates, and caches warm runs', async (t) => {
  const home = makeTempHome(t);
  const convDir = path.join(home, '.gemini', 'antigravity', 'conversations');
  fs.mkdirSync(convDir, { recursive: true });

  const makeGenBlob = (reqId, netIn, out, cacheRead, stepIdx, modelId = '') => {
    const usageMsg = Buffer.concat([
      encodeVarintField(1, 1427),
      encodeVarintField(2, netIn),
      encodeVarintField(3, out),
      encodeVarintField(5, cacheRead),
      encodeBytesField(7, Buffer.from(reqId, 'utf8')),
    ]);
    const f1Parts = [encodeBytesField(4, usageMsg)];
    if (modelId) f1Parts.push(encodeBytesField(19, Buffer.from(modelId, 'utf8')));
    const f1Msg = Buffer.concat(f1Parts);
    const f2Packed = encodeVarint(stepIdx);
    return Buffer.concat([encodeBytesField(1, f1Msg), encodeBytesField(2, f2Packed)]);
  };
  const makeStepMeta = (unixSec) => encodeBytesField(1, encodeVarintField(1, unixSec));

  const createConvDb = (filename, calls) => {
    const db = new DatabaseSync(path.join(convDir, filename));
    db.exec(`
      CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB);
      CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
    `);
    const insStep = db.prepare('INSERT INTO steps VALUES (?, ?)');
    const insGen = db.prepare('INSERT INTO gen_metadata VALUES (?, ?)');
    calls.forEach((c, idx) => {
      insStep.run(c.stepIdx, makeStepMeta(c.ts));
      insGen.run(idx, makeGenBlob(c.reqId, c.netIn, c.out, c.cacheRead, c.stepIdx, c.modelId || ''));
    });
    db.close();
  };

  // Call 1 on 2026-12-10 Beijing (gemini-4-neon); Call 2 at 17:00 UTC = 2026-12-11 01:00 Beijing (no model -> unknown)
  const tsDay1 = Math.floor(Date.parse('2026-12-10T04:00:00Z') / 1000);
  const tsDay2 = Math.floor(Date.parse('2026-12-10T17:00:00Z') / 1000);
  createConvDb('conv-a.db', [
    { reqId: 'req-unique-1', netIn: 10_000, out: 1_000, cacheRead: 90_000, stepIdx: 1, ts: tsDay1, modelId: 'gemini-4-neon' },
    { reqId: 'req-shared-2', netIn: 20_000, out: 2_000, cacheRead: 180_000, stepIdx: 2, ts: tsDay2 },
  ]);
  // Duplicate request_id in conv-b must be counted ONCE
  createConvDb('conv-b.db', [
    { reqId: 'req-shared-2', netIn: 20_000, out: 2_000, cacheRead: 180_000, stepIdx: 1, ts: tsDay2 },
  ]);

  const first = await getAntigravityTokens(home);
  assert.equal(first.historyComplete, true);
  assert.equal(first.antigravity.total, 303_000);
  assert.equal(first.antigravity.norm, 33_000);
  assert.equal(first.antigravity.in, 300_000);
  assert.equal(first.antigravity.out, 3_000);
  assert.equal(first.antigravity.cache_read, 270_000);
  assert.equal(first.antigravity.models['gemini-4-neon'].total, 101_000);
  assert.equal(first.antigravity.models.unknown.total, 202_000);
  assert.equal(first.antigravity.model, 'gemini-4-neon');
  assert.ok(first.antigravity.dedup?.signature);
  assert.equal(first.history['2026-12-10'].antigravity.total, 101_000);
  assert.equal(first.history['2026-12-10'].antigravity.models['gemini-4-neon'].total, 101_000);
  assert.equal(first.history['2026-12-11'].antigravity.total, 202_000);
  assert.ok(fs.existsSync(path.join(home, '.tsalon', 'antigravity-cache-v2.json')));

  // Warm cache run must return identical result
  const second = await getAntigravityTokens(home);
  assert.deepEqual(second, first);

  // WAL invalidation: updating the .db-wal without touching main .db must invalidate cache!
  const walDbPath = path.join(convDir, 'conv-a.db');
  const mainStat = fs.statSync(walDbPath);
  const walDb = new DatabaseSync(walDbPath);
  walDb.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
  walDb.prepare('INSERT INTO steps VALUES (?, ?)').run(3, makeStepMeta(tsDay1));
  walDb.prepare('INSERT INTO gen_metadata VALUES (?, ?)').run(
    2,
    makeGenBlob('req-wal-3', 5_000, 500, 45_000, 3, 'gemini-4-carbon'),
  );
  // Restore main .db mtime to simulate an active WAL where main .db mtime hasn't changed yet
  fs.utimesSync(walDbPath, mainStat.atime, mainStat.mtime);
  const afterWal = await getAntigravityTokens(home);
  walDb.close();
  assert.equal(afterWal.antigravity.total, 353_500, 'WAL changes must invalidate Antigravity SQLite cache');
  assert.equal(afterWal.antigravity.models['gemini-4-carbon'].total, 50_500);
});

test('multi-device integrity: unique random device_id, partial-scan preservation, synced-store dedup, and watermark reset recovery', async (t) => {
  const homeA = makeTempHome(t);
  const homeB = makeTempHome(t);
  const idA = getOrCreateDeviceId(homeA);
  const idB = getOrCreateDeviceId(homeB);
  assert.notEqual(idA, idB, 'two fresh installs on the same host must never collide');
  assert.equal(getOrCreateDeviceId(homeA), idA, 'device_id must persist across runs');

  const redis = new FakeRedis();
  const sharedSig = 'a'.repeat(64);
  const sharedMinhash = Array.from({ length: 12 }, (_, i) => String(i).padStart(12, '0'));

  // Device A uploads Antigravity + Claude + codex_proxy + Codex v5 ledger
  await kvModule.updateTokenUsageWithRedis(redis, 'u-multi', 'Multi Dev', '', {
    antigravity: { total: 1_000_000, raw_total: 1_000_000, in: 950_000, out: 50_000, cache_read: 900_000, cache_write: 0, model: 'gemini-2.5-pro', dedup: { signature: sharedSig, minhash: sharedMinhash } },
    codex_proxy: { total: 200_000, raw_total: 200_000, in: 180_000, out: 20_000, cache_read: 150_000, cache_write: 0 },
    cursor: { total: 500_000, raw_total: 500_000, in: 450_000, out: 50_000, cache_read: 0, cache_write: 0 },
  }, 'dev-a', {
    historyData: {
      '2026-12-10': {
        antigravity: { total: 1_000_000, raw_total: 1_000_000, in: 950_000, out: 50_000, cache_read: 900_000, cache_write: 0, model: 'gemini-2.5-pro', day_signature: sharedSig },
      },
    },
    historyCompleteTools: ['antigravity'],
    codexLedger: ledgerPayload([turnRecord('multi-codex', 300_000)]),
  });

  // 1. Device A partial scan omits Antigravity -> previously uploaded Antigravity must NOT be wiped!
  await kvModule.updateTokenUsageWithRedis(redis, 'u-multi', 'Multi Dev', '', {
    cursor: { total: 500_000, raw_total: 500_000, in: 450_000, out: 50_000, cache_read: 0, cache_write: 0 },
  }, 'dev-a');
  let profile = await kvModule.getUserRankDataWithRedis(redis, 'u-multi');
  assert.equal(profile.tokens.antigravity.total, 1_000_000);
  assert.equal(profile.tokens.codex_proxy.total, 200_000);
  assert.equal(profile.tokens.codex.total, 300_000);

  // 2. Device B uploads the SAME synced Antigravity store (same dedup signature & day_signature)
  // -> must be deduplicated (counted ONCE, not 2x) in both lifetime and period!
  await kvModule.updateTokenUsageWithRedis(redis, 'u-multi', 'Multi Dev', '', {
    antigravity: { total: 1_000_000, raw_total: 1_000_000, in: 950_000, out: 50_000, cache_read: 900_000, cache_write: 0, model: 'gemini-2.5-pro', dedup: { signature: sharedSig, minhash: sharedMinhash } },
  }, 'dev-b', {
    historyData: {
      '2026-12-10': {
        antigravity: { total: 1_000_000, raw_total: 1_000_000, in: 950_000, out: 50_000, cache_read: 900_000, cache_write: 0, model: 'gemini-2.5-pro', day_signature: sharedSig },
      },
    },
    historyCompleteTools: ['antigravity'],
  });
  profile = await kvModule.getUserRankDataWithRedis(redis, 'u-multi');
  assert.equal(profile.tokens.antigravity.total, 1_000_000, 'synced Antigravity store must not double-count across devices');
  const dayEvents = (await readCodexLedgerTimeseries(redis, 'u-multi', '2026-12-10')).map(JSON.parse);
  assert.equal(aggregateRankEvents(dayEvents).tokens.antigravity.total, 1_000_000, 'synced daily event must not double-count');

  // 3. History-less tool (`cursor`) resets locally (500K -> 20K -> 50K) -> counts +30K real new usage & advances lifetime to 530K!
  await kvModule.updateTokenUsageWithRedis(redis, 'u-multi', 'Multi Dev', '', {
    cursor: { total: 20_000, raw_total: 20_000, in: 18_000, out: 2_000, cache_read: 0, cache_write: 0 },
  }, 'dev-a');
  await kvModule.updateTokenUsageWithRedis(redis, 'u-multi', 'Multi Dev', '', {
    cursor: { total: 50_000, raw_total: 50_000, in: 45_000, out: 5_000, cache_read: 0, cache_write: 0 },
  }, 'dev-a');
  profile = await kvModule.getUserRankDataWithRedis(redis, 'u-multi');
  assert.equal(profile.tokens.cursor.total, 530_000, 'post-reset growth must advance lifetime instead of freezing');
});

test('Cursor reads modern 0.45+ cursorDiskKV bubbleId/composerData in addition to legacy ItemTable and supports custom cursorDirs', async (t) => {
  const home = makeTempHome(t);
  const customCursorDir = path.join(home, 'custom-cursor-store');
  fs.mkdirSync(path.join(home, '.tsalon'), { recursive: true });
  fs.mkdirSync(customCursorDir, { recursive: true });
  fs.writeFileSync(path.join(home, '.tsalon', 'config.json'), JSON.stringify({ cursorDirs: [customCursorDir] }));

  const dbPath = path.join(customCursorDir, 'state.vscdb');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE cursorDiskKV (key TEXT PRIMARY KEY, value TEXT);
  `);
  // Legacy ItemTable: 300 chars -> 100 tokens
  db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('workbench.chat.legacy', 'a'.repeat(300));
  // Modern Cursor 0.45+ cursorDiskKV: 3000 + 600 = 3600 chars -> 1200 tokens (unrelated key ignored)
  db.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)').run('bubbleId:comp1:b1', 'b'.repeat(3000));
  db.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)').run('composerData:comp1', 'c'.repeat(600));
  db.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)').run('checkpointId:comp1', 'x'.repeat(9000));
  db.close();

  const result = await getCursorTokens(home);
  assert.equal(result.total, 1300);
});

test('rankBreakdowns resolves legacy profiles without explicit model to canonical tool defaults instead of unknown', () => {
  const breakdown = rankBreakdowns('all', [], {
    total: 500_000,
    claude: { total: 400_000, norm: 100_000, cost: 2.0 },
    cursor: { total: 100_000, norm: 100_000, cost: 0.5 },
  }, 'total');
  assert.equal(breakdown.models['claude-3-5-sonnet'], 400_000);
  assert.equal(breakdown.models['gpt-5.6-sol'], 100_000);
  assert.equal(breakdown.models.unknown, undefined);
});

test('forced update v5 triggers upgrade on schedule-v4 clients and AGENT_VERSION is >= 13', (t) => {
  const home = makeTempHome(t);
  fs.mkdirSync(path.join(home, '.tsalon'), { recursive: true });
  fs.writeFileSync(path.join(home, '.tsalon', 'schedule-v4'), '4');
  assert.ok(AGENT_VERSION >= 13);
  assert.equal(needsScheduleUpgrade({ required_schedule_version: 5 }, home), true);
  fs.writeFileSync(path.join(home, '.tsalon', 'schedule-v5'), '5');
  assert.equal(needsScheduleUpgrade({ required_schedule_version: 5 }, home), false);
});

test('Windows multi-drive and WSL2 auto-discovery locates non-default tool dirs while keeping isolated temp homes inert', (t) => {
  const home = makeTempHome(t);
  const fakeDriveE = makeTempHome(t);
  const fakeWslHome = makeTempHome(t);
  fs.mkdirSync(path.join(fakeDriveE, 'codex'), { recursive: true });
  fs.mkdirSync(path.join(fakeWslHome, '.codex'), { recursive: true });
  fs.mkdirSync(path.join(fakeWslHome, 'codex'), { recursive: true });

  // Isolated temp home without explicit overrides must never touch real host secondary drives
  assert.deepEqual(discoverExtraToolRoots(home, ['.codex', 'codex']), []);

  // Explicit driveRoots + wslHomes discovers both secondary drive and WSL dot-folder
  const found = discoverExtraToolRoots(home, ['.codex', 'codex'], {
    driveRoots: [fakeDriveE],
    wslHomes: [fakeWslHome],
  });
  assert.equal(found.length, 2);
  assert.ok(found.some((p) => p.endsWith(path.join('codex')) && p.startsWith(fakeDriveE)));
  assert.ok(found.some((p) => p.endsWith('.codex') && p.startsWith(fakeWslHome)));
});

test('client model table normalizes new models and Antigravity v2->v3 auto-reparses stale unknown cache entries', async (t) => {
  assert.equal(normalizeCachedModelId('gemini-4-helium'), 'gemini-helium');
  assert.equal(normalizeCachedModelId('claude-opus-5-6'), 'claude-opus-5-6');
  assert.equal(normalizeCachedModelId('claude-sonnet-5.6'), 'claude-sonnet-5-6');
  assert.equal(normalizeCachedModelId('deepseek-v4.1-flash'), 'deepseek-v4.1-flash');
  assert.equal(normalizeCachedModelId('deepseek-v4.1-flash-offpeak'), 'deepseek-v4.1-flash-offpeak');

  const home = makeTempHome(t);
  const convDir = path.join(home, '.gemini', 'antigravity', 'conversations');
  fs.mkdirSync(convDir, { recursive: true });
  const dbPath = path.join(convDir, 'helium.db');

  const encVarint = (n) => {
    const out = [];
    let v = BigInt(n);
    while (v >= 0x80n) { out.push(Number((v & 0x7fn) | 0x80n)); v >>= 7n; }
    out.push(Number(v));
    return Buffer.from(out);
  };
  const fieldVarint = (f, val) => Buffer.concat([encVarint((f << 3) | 0), encVarint(val)]);
  const fieldBytes = (f, buf) => Buffer.concat([encVarint((f << 3) | 2), encVarint(buf.length), buf]);
  const makeStepMeta = (tsSec) => fieldBytes(1, fieldVarint(1, tsSec));
  const makeGenBlob = (reqId, netIn, out, cacheRead, stepIdx, modelId) => {
    const f4 = Buffer.concat([
      fieldVarint(2, netIn),
      fieldVarint(3, out),
      fieldVarint(5, cacheRead),
      fieldBytes(7, Buffer.from(reqId, 'utf8')),
    ]);
    const f1 = Buffer.concat([fieldBytes(4, f4), fieldBytes(19, Buffer.from(modelId, 'utf8'))]);
    return Buffer.concat([fieldBytes(1, f1), fieldBytes(2, encVarint(stepIdx))]);
  };

  const tsSec = Math.floor(Date.parse('2026-12-26T04:00:00Z') / 1000);
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB); CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB); CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);');
  db.prepare('INSERT INTO steps VALUES (?, ?)').run(1, makeStepMeta(tsSec));
  db.prepare('INSERT INTO gen_metadata VALUES (?, ?)').run(0, makeGenBlob('req-helium-1', 1000, 200, 8800, 1, 'gemini-4-helium'));
  db.close();

  // Seed a stale v2 cache entry with 'unknown' matching current file stat
  const stat = fs.statSync(dbPath);
  const cryptoMod = await import('node:crypto');
  const cacheKey = cryptoMod.createHash('sha256').update(`ag-db-v2|${fs.realpathSync(dbPath)}`).digest('hex');
  fs.mkdirSync(path.join(home, '.tsalon'), { recursive: true });
  fs.writeFileSync(path.join(home, '.tsalon', 'antigravity-cache-v2.json'), JSON.stringify({
    version: 2,
    files: {
      [cacheKey]: {
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        walSize: 0,
        walMtimeMs: 0,
        entries: [['deadbeef', '2026-12-26', 1000, 200, 8800, 'unknown']],
      },
    },
  }));

  const recovered = await getAntigravityTokens(home);
  assert.equal(recovered.antigravity.total, 10_000);
  assert.equal(recovered.antigravity.model, 'gemini-helium');
  assert.equal(recovered.antigravity.models['gemini-helium'].total, 10_000);
  assert.equal(recovered.antigravity.models.unknown, undefined);

  // Lock/unreadable safety: corrupting/locking the DB must NEVER overwrite prior valid cache entries with []
  fs.writeFileSync(dbPath, 'not-a-valid-sqlite-file-simulating-read-failure');
  const duringFailure = await getAntigravityTokens(home);
  assert.equal(duringFailure.antigravity.total, 10_000, 'unreadable DB must preserve prior valid cached entries');
  const persistedCache = JSON.parse(fs.readFileSync(path.join(home, '.tsalon', 'antigravity-cache-v2.json'), 'utf8'));
  assert.equal(persistedCache.version, 3);
  assert.equal(persistedCache.files[cacheKey].entries.length, 1);
});

test('Cursor and WorkBuddy extract dated per-day Beijing history while keeping existing return shape', async (t) => {
  const home = makeTempHome(t);
  const cursorDir = path.join(home, 'cursor-dated');
  fs.mkdirSync(path.join(home, '.tsalon'), { recursive: true });
  fs.mkdirSync(cursorDir, { recursive: true });
  fs.writeFileSync(path.join(home, '.tsalon', 'config.json'), JSON.stringify({ cursorDirs: [cursorDir] }));

  const cDb = new DatabaseSync(path.join(cursorDir, 'state.vscdb'));
  cDb.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE cursorDiskKV (key TEXT PRIMARY KEY, value TEXT);');
  const day1Payload = JSON.stringify({ createdAt: Date.parse('2026-12-20T04:00:00Z'), text: 'a'.repeat(240) });
  const day2Payload = JSON.stringify({ lastUpdatedAt: '2026-12-20T17:00:00.000Z', text: 'b'.repeat(540) });
  cDb.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)').run('bubbleId:c1:b1', day1Payload);
  cDb.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)').run('composerData:c2', day2Payload);
  cDb.close();

  const cursorRes = await getCursorTokens(home);
  assert.ok(cursorRes.total > 0);
  assert.equal(Object.keys(cursorRes).includes('_history'), false, '_history must stay non-enumerable');
  assert.ok(cursorRes._history['2026-12-20']?.cursor?.total > 0);
  assert.ok(cursorRes._history['2026-12-21']?.cursor?.total > 0);
  assert.equal(cursorRes._historyComplete, true);

  const wbDir = path.join(home, '.workbuddy');
  fs.mkdirSync(wbDir, { recursive: true });
  const wbDb = new DatabaseSync(path.join(wbDir, 'workbuddy.db'));
  wbDb.exec('CREATE TABLE session_usage (id INTEGER PRIMARY KEY, used INTEGER, created_at TEXT)');
  wbDb.prepare('INSERT INTO session_usage (used, created_at) VALUES (?, ?)').run(4000, '2026-12-24T05:00:00Z');
  wbDb.prepare('INSERT INTO session_usage (used, created_at) VALUES (?, ?)').run(6000, '2026-12-24T17:30:00Z');
  wbDb.close();

  const wbRes = await scanWorkbuddy(home);
  assert.equal(wbRes.total, 10_000);
  assert.equal(wbRes._history['2026-12-24']?.workbuddy?.total, 4000);
  assert.equal(wbRes._history['2026-12-25']?.workbuddy?.total, 6000);
  assert.equal(wbRes._historyComplete, true);
});

test('new scanners parse Gemini CLI, OpenCode, Windsurf, Copilot, and Aider with daily history', async (t) => {
  const home = makeTempHome(t);

  // 1. Gemini CLI
  const geminiChats = path.join(home, '.gemini', 'tmp', 'proj123', 'chats');
  fs.mkdirSync(geminiChats, { recursive: true });
  fs.writeFileSync(path.join(geminiChats, 'session-2026-12-25.json'), JSON.stringify({
    sessionId: 'g-sess-1',
    startTime: '2026-12-25T03:00:00Z',
    messages: [
      { id: 'gm1', timestamp: '2026-12-25T03:05:00Z', type: 'gemini', model: 'gemini-3-pro', tokens: { input: 5000, output: 1000, cached: 3000, thoughts: 500, total: 6500 } },
    ],
  }));
  const geminiRes = getGeminiCliTokens(home);
  assert.equal(geminiRes.historyComplete, true);
  assert.equal(geminiRes.gemini.total, 6500);
  assert.equal(geminiRes.gemini.cache_read, 3000);
  assert.equal(geminiRes.gemini.model, 'gemini-3-pro');
  assert.equal(geminiRes.history['2026-12-25'].gemini.total, 6500);

  // 2. OpenCode (SQLite + legacy JSON dedup)
  const ocDir = path.join(home, '.local', 'share', 'opencode');
  fs.mkdirSync(path.join(ocDir, 'storage', 'message', 's1'), { recursive: true });
  const ocDb = new DatabaseSync(path.join(ocDir, 'opencode.db'));
  ocDb.exec('CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT)');
  ocDb.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run(
    'msg-sql-1',
    's1',
    Date.parse('2026-12-25T08:00:00Z'),
    JSON.stringify({
      role: 'assistant',
      modelID: 'claude-sonnet-4-6',
      tokens: { input: 1000, output: 400, reasoning: 100, cache: { read: 8000, write: 500 } },
      time: { completed: Date.parse('2026-12-25T08:00:00Z') },
    }),
  );
  ocDb.close();
  fs.writeFileSync(path.join(ocDir, 'storage', 'message', 's1', 'msg-json-2.json'), JSON.stringify({
    id: 'msg-json-2',
    role: 'assistant',
    modelID: 'deepseek-v4.1-flash',
    tokens: { input: 2000, output: 500, cache: { read: 0, write: 0 } },
    time: { completed: Date.parse('2026-12-26T04:00:00Z') },
  }));
  const ocRes = await getOpenCodeTokens(home);
  assert.equal(ocRes.historyComplete, true);
  assert.equal(ocRes.opencode.total, 12_500);
  assert.equal(ocRes.opencode.cache_read, 8000);
  assert.equal(ocRes.opencode.cache_write, 500);
  assert.equal(ocRes.history['2026-12-25'].opencode.total, 10_000);
  assert.equal(ocRes.history['2026-12-26'].opencode.total, 2500);
  assert.equal(ocRes.opencode.models['claude-sonnet-4-6'].total, 10_000);
  assert.equal(ocRes.opencode.models['deepseek-v4.1-flash'].total, 2500);

  // 3. Windsurf Cascade
  const wsDir = path.join(home, '.codeium', 'windsurf', 'cascade');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'conv1.pb'), Buffer.alloc(3000, 0x41));
  const wsRes = await getWindsurfTokens(home);
  assert.equal(wsRes.total, 1000);

  // 4. GitHub Copilot Chat
  const copDir = path.join(home, '.config', 'Code', 'User', 'workspaceStorage', 'abc', 'chatSessions');
  fs.mkdirSync(copDir, { recursive: true });
  fs.writeFileSync(path.join(copDir, 'chat1.json'), JSON.stringify({
    sessionId: 'cop-sess-1',
    creationDate: Date.parse('2026-12-26T06:00:00Z'),
    requests: [
      {
        requestId: 'cop-req-1',
        timestamp: Date.parse('2026-12-26T06:05:00Z'),
        message: { text: 'Explain this function' },
        result: { metadata: { usage: { promptTokens: 1200, completionTokens: 300 } } },
      },
    ],
  }));
  const copRes = getCopilotTokens(home);
  assert.equal(copRes.historyComplete, true);
  assert.equal(copRes.copilot.total, 1500);
  assert.equal(copRes.history['2026-12-26'].copilot.total, 1500);

  // 5. Aider
  fs.writeFileSync(path.join(home, '.aider.chat.history.md'), [
    '# aider chat started at 2026-12-24 10:00:00',
    '#### user',
    'x'.repeat(299),
    '# aider chat started at 2026-12-25 14:00:00',
    '#### assistant',
    'y'.repeat(599),
  ].join('\n'));
  const aiderRes = getAiderTokens(home);
  assert.equal(aiderRes.historyComplete, true);
  assert.ok(aiderRes.aider.total >= 300);
  assert.ok(aiderRes.history['2026-12-24'].aider.total >= 100);
  assert.ok(aiderRes.history['2026-12-25'].aider.total >= 200);
});
