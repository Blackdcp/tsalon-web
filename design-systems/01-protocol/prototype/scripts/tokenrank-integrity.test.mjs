import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { getClaudeTokens, getCodexTokens } from '../public/scripts/agent.mjs';
import { scanCodexLedger } from '../public/scripts/codex-ledger.mjs';
import { MODEL_PRICING, normalizeModelId, priceUsage } from '../src/lib/token-pricing.mjs';
import { validateTurnRecord } from '../src/lib/tokenrank-domain.mjs';
import * as kvModule from '../src/lib/kv.ts';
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

test('Claude Code does not overwrite server history or mismatch counters when local jsonl is smaller than .claude.json snapshot', (t) => {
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
  assert.equal(result.historyComplete, false);
  assert.equal(result.claude.total, 10000);
  assert.equal(result.claude.in + result.claude.out, result.claude.total);
  assert.equal(result.claude.cache_read, 8000);
  assert.equal(result.claude.cache_write, 800);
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
