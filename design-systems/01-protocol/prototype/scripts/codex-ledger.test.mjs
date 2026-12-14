import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { readOfficialCodexAudit, scanCodexLedger } from '../public/scripts/codex-ledger.mjs';
import { readCodexLedgerView, syncCodexLedger } from '../src/lib/codex-ledger.ts';
import { ledgerPayload, sessionMeta, tempHome, tokenCount, turnContext, writeSession, writeTurn } from './helpers/codex-fixtures.mjs';
import { FakeRedis } from './helpers/fake-redis.mjs';

test('official audit hashes email locally and never returns it', async () => {
  const audit = await readOfficialCodexAudit({
    token: 'upload-secret',
    rpc: {
      readAccount: async () => ({ type: 'chatgpt', email: 'Black@Example.com ' }),
      readUsage: async () => ({
        summary: { lifetimeTokens: 14_096_012_943 },
        dailyUsageBuckets: [{ date: '2026-08-22', tokens: 1_715_126_863 }],
      }),
      close: async () => {},
    },
  });

  assert.deepEqual(audit, {
    account_audit_key: '68f1ad955a676123a5279c16420a3f6e1ce37d27a59335140791db6b2573663a',
    lifetime_tokens: 14_096_012_943,
    daily_buckets: [{ date: '2026-08-22', tokens: 1_715_126_863 }],
    observed_at: audit.observed_at,
  });
  assert.match(audit.observed_at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(JSON.stringify(audit).includes('example.com'), false);
});

test('official audit declines accounts without a stable ChatGPT email', async () => {
  const audit = await readOfficialCodexAudit({
    token: 'upload-secret',
    rpc: {
      readAccount: async () => ({ type: 'api_key', email: 'black@example.com' }),
      readUsage: async () => ({ summary: { lifetimeTokens: 9 }, dailyUsageBuckets: [] }),
      close: async () => {},
    },
  });

  assert.equal(audit, null);
});

test('official audit cleanup failure cannot block the ledger upload path', async () => {
  const audit = await readOfficialCodexAudit({
    token: 'upload-secret',
    rpc: {
      readAccount: async () => ({ type: 'chatgpt', email: 'black@example.com' }),
      readUsage: async () => ({ summary: { lifetimeTokens: 9 }, dailyUsageBuckets: [] }),
      close: async () => { throw new Error('close failed'); },
    },
  });

  assert.equal(audit?.lifetime_tokens, 9);
});

test('cached input remains inside total and only norm excludes it', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'account-a.jsonl', [
    sessionMeta('session-a'),
    turnContext('turn-a', 'gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:00Z', {
      total_tokens: 110, input_tokens: 100, output_tokens: 10,
      cached_input_tokens: 60, cache_write_input_tokens: 0,
    }),
    tokenCount('2026-08-18T02:00:01Z', {
      total_tokens: 250, input_tokens: 225, output_tokens: 25,
      cached_input_tokens: 180, cache_write_input_tokens: 0,
    }),
    tokenCount('2026-08-18T02:00:01Z', {
      total_tokens: 250, input_tokens: 225, output_tokens: 25,
      cached_input_tokens: 180, cache_write_input_tokens: 0,
    }),
  ]);

  const scan = await scanCodexLedger(home);
  assert.equal(scan.records.length, 1);
  assert.equal(scan.summary.total, 250);
  assert.equal(scan.summary.norm, 70);
  assert.equal(scan.summary.cache_read, 180);
});

test('different historical accounts add while replayed turns dedupe', async (t) => {
  const home = tempHome(t);
  writeTurn(home, 'one.jsonl', 'session-a', 'turn-a', 110);
  writeTurn(home, 'fork-replay.jsonl', 'session-a', 'turn-a', 110);
  writeTurn(home, 'account-b.jsonl', 'session-b', 'turn-b', 220);
  const scan = await scanCodexLedger(home);
  assert.equal(scan.records.length, 2);
  assert.equal(scan.summary.total, 330);
});

test('a corrupt file uses its last-known-good records while healthy files continue updating', async (t) => {
  const home = tempHome(t);
  const redis = new FakeRedis();
  const brokenName = 'private-project-broken.jsonl';
  const brokenPath = path.join(home, '.codex', 'sessions', '2026', '08', '18', brokenName);
  writeSession(home, brokenName, [
    { ...sessionMeta('cached-session'), payload: { id: 'cached-session', file_path: '/private/project' } },
    { ...turnContext('cached-turn', 'customer-secret-project'), payload: { turn_id: 'cached-turn', model: 'customer-secret-project', prompt: 'private prompt' } },
    tokenCount('2026-08-18T02:00:00Z', { input_tokens: 10, output_tokens: 0 }),
  ]);

  const initial = await scanCodexLedger(home);
  await syncCodexLedger(redis, 'u1', 'mac', ledgerPayload(initial.records));
  fs.appendFileSync(brokenPath, '\n{"type":"event_msg","payload":');
  writeTurn(home, 'healthy-new.jsonl', 'healthy-session', 'healthy-turn', 20);

  const partial = await scanCodexLedger(home);
  assert.equal(partial.authoritative, true);
  assert.equal(partial.files.skipped, 1);
  assert.equal(partial.files.stale, 1);
  assert.deepEqual(partial.records.map((record) => record.total).sort((a, b) => a - b), [10, 20]);
  await syncCodexLedger(redis, 'u1', 'mac', ledgerPayload(partial.records));
  assert.equal((await readCodexLedgerView(redis, 'u1')).summary.lifetime.total, 30);

  const serializedCache = fs.readFileSync(path.join(home, '.tsalon', 'codex-session-cache-v5.json'), 'utf8');
  for (const secret of [brokenName, 'healthy-new.jsonl', '/private/project', 'private prompt', 'customer-secret-project']) {
    assert.equal(serializedCache.includes(secret), false);
  }

  fs.rmSync(brokenPath);
  const afterDelete = await scanCodexLedger(home);
  assert.equal(afterDelete.authoritative, true);
  assert.equal(afterDelete.files.skipped, 0);
  assert.deepEqual(afterDelete.records.map((record) => record.total), [20]);
  // Default merge sync preserves previously uploaded history even when a local
  // file is pruned from disk; explicit pruneMissing still deletes it.
  await syncCodexLedger(redis, 'u1', 'mac', ledgerPayload(afterDelete.records));
  assert.equal((await readCodexLedgerView(redis, 'u1')).summary.lifetime.total, 30);
  await syncCodexLedger(redis, 'u1', 'mac', ledgerPayload(afterDelete.records), { pruneMissing: true });
  assert.equal((await readCodexLedgerView(redis, 'u1')).summary.lifetime.total, 20);
});

test('a cached file deleted between stat and read is removed from local cache while server history is preserved by default', async (t) => {
  const home = tempHome(t);
  const redis = new FakeRedis();
  const fileName = 'deleted-during-read.jsonl';
  const filePath = path.join(home, '.codex', 'sessions', '2026', '08', '18', fileName);
  writeTurn(home, fileName, 'deleted-session', 'deleted-turn', 10);
  const initial = await scanCodexLedger(home);
  await syncCodexLedger(redis, 'u1', 'mac', ledgerPayload(initial.records));
  fs.appendFileSync(filePath, '\n');

  const originalCreateReadStream = fs.createReadStream;
  fs.createReadStream = function readAfterDelete(target, ...args) {
    if (String(target) === filePath) fs.rmSync(filePath);
    return originalCreateReadStream.call(this, target, ...args);
  };
  let deleted;
  try {
    deleted = await scanCodexLedger(home);
  } finally {
    fs.createReadStream = originalCreateReadStream;
  }

  assert.equal(deleted.authoritative, true);
  assert.equal(deleted.files.deleted, 1);
  assert.deepEqual(deleted.records, []);
  await syncCodexLedger(redis, 'u1', 'mac', ledgerPayload(deleted.records));
  assert.equal((await readCodexLedgerView(redis, 'u1')).summary.lifetime.total, 10);
  await syncCodexLedger(redis, 'u1', 'mac', ledgerPayload(deleted.records), { pruneMissing: true });
  assert.equal((await readCodexLedgerView(redis, 'u1')).summary.lifetime.total, 0);
  const cache = JSON.parse(fs.readFileSync(path.join(home, '.tsalon', 'codex-session-cache-v5.json'), 'utf8'));
  assert.deepEqual(cache.files, {});
});

test('a first-seen corrupt file is diagnosed without blocking healthy authoritative records', async (t) => {
  const home = tempHome(t);
  writeTurn(home, 'healthy.jsonl', 'healthy-first-session', 'healthy-first-turn', 20);
  writeSession(home, 'first-seen-private.jsonl', [
    sessionMeta('broken-first-session'),
    { type: 'event_msg', payload: { prompt: 'secret first-seen prompt' } },
  ]);
  fs.appendFileSync(
    path.join(home, '.codex', 'sessions', '2026', '08', '18', 'first-seen-private.jsonl'),
    '\n{"truncated":',
  );

  const scan = await scanCodexLedger(home);
  assert.equal(scan.authoritative, true);
  assert.equal(scan.files.skipped, 1);
  assert.equal(scan.files.stale, 0);
  assert.deepEqual(scan.records.map((record) => record.total), [20]);
});

test('inherited model property names normalize to unknown in client records and cache', async (t) => {
  const home = tempHome(t);
  for (const [index, model] of ['constructor', '__proto__'].entries()) {
    writeSession(home, `inherited-model-${index}.jsonl`, [
      sessionMeta(`inherited-session-${index}`),
      turnContext(`inherited-turn-${index}`, model),
      tokenCount('2026-08-18T02:00:00Z', { input_tokens: 10, output_tokens: 0 }),
    ]);
  }

  const scan = await scanCodexLedger(home);
  assert.deepEqual(scan.records.map((record) => record.model), ['unknown', 'unknown']);
  const cache = fs.readFileSync(path.join(home, '.tsalon', 'codex-session-cache-v5.json'), 'utf8');
  assert.equal(cache.includes('constructor'), false);
  assert.equal(cache.includes('__proto__'), false);
});

test('legacy sessions without turn ids use stable content-free fallback turn keys', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'legacy-private-path.jsonl', [
    { ...sessionMeta('legacy-session'), payload: { id: 'legacy-session', file_path: '/secret/project' } },
    { type: 'turn_context', timestamp: '2026-08-18T00:00:01Z', payload: { model: 'gpt-5.6-sol', prompt: 'private prompt' } },
    tokenCount('2026-08-18T02:00:00Z', { input_tokens: 90, output_tokens: 10, cached_input_tokens: 60 }),
    tokenCount('2026-08-18T02:00:01Z', { input_tokens: 225, output_tokens: 25, cached_input_tokens: 180 }),
  ]);

  const first = await scanCodexLedger(home);
  fs.rmSync(path.join(home, '.tsalon', 'codex-session-cache-v5.json'));
  const second = await scanCodexLedger(home);

  assert.equal(first.records.length, 2);
  assert.equal(first.summary.total, 250);
  assert.deepEqual(second.records.map((record) => record.turn_key), first.records.map((record) => record.turn_key));
  const serialized = JSON.stringify(first.records);
  assert.equal(serialized.includes('private prompt'), false);
  assert.equal(serialized.includes('/secret/project'), false);
  assert.equal(serialized.includes('legacy-private-path.jsonl'), false);
});

test('legacy fallback dedupes replayed last usage without using sequence in its fingerprint', async (t) => {
  const home = tempHome(t);
  const replay = {
    type: 'event_msg',
    timestamp: '2026-08-18T02:00:00Z',
    payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 90, output_tokens: 10, cached_input_tokens: 60 } } },
  };
  writeSession(home, 'legacy-last-usage.jsonl', [
    sessionMeta('legacy-last-session'),
    { type: 'turn_context', timestamp: '2026-08-18T00:00:01Z', payload: { model: 'gpt-5.6-sol' } },
    replay,
    structuredClone(replay),
  ]);

  const scan = await scanCodexLedger(home);
  assert.equal(scan.records.length, 1);
  assert.equal(scan.summary.total, 100);
});

test('one turn crossing Beijing midnight keeps two exact daily buckets', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'cross-midnight.jsonl', [
    sessionMeta('session-midnight'), turnContext('turn-midnight', 'gpt-5.6-sol'),
    tokenCount('2026-08-18T15:59:59Z', { total_tokens: 110, input_tokens: 100, output_tokens: 10, cached_input_tokens: 60 }),
    tokenCount('2026-08-18T16:00:01Z', { total_tokens: 220, input_tokens: 200, output_tokens: 20, cached_input_tokens: 120 }),
  ]);
  const first = await scanCodexLedger(home);
  assert.deepEqual(Object.keys(first.records[0].daily).sort(), ['2026-08-18', '2026-08-19']);
  assert.equal(Object.values(first.records[0].daily).reduce((sum, day) => sum + day.total, 0), first.records[0].total);
  assert.equal(first.files.parsed, first.files.total);
  assert.equal(first.files.cached, 0);
  const second = await scanCodexLedger(home);
  assert.deepEqual(second.records, first.records);
  assert.deepEqual(second.summary, first.summary);
  assert.equal(second.files.parsed, 0);
  assert.equal(second.files.cached, second.files.total);
});

test('total always derives from input and output, not an inconsistent upstream total', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'inconsistent-total.jsonl', [
    sessionMeta('inconsistent'), turnContext('turn-inconsistent', 'gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:00Z', { total_tokens: 999, input_tokens: 100, output_tokens: 10, cached_input_tokens: 60 }),
  ]);
  const scan = await scanCodexLedger(home);
  assert.equal(scan.records[0].total, 110);
  assert.equal(scan.summary.total, 110);
  assert.equal(scan.records[0].daily['2026-08-18'].total, 110);
});

test('last usage entries with total_tokens count each unique fingerprint as a full call', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'last-usage-total.jsonl', [
    sessionMeta('last-usage'), turnContext('last-turn', 'gpt-5.6-sol'),
    { type: 'event_msg', timestamp: '2026-08-18T02:00:00Z', payload: { type: 'token_count', info: { last_token_usage: { total_tokens: 100, input_tokens: 100, output_tokens: 0 } } } },
    { type: 'event_msg', timestamp: '2026-08-18T02:00:01Z', payload: { type: 'token_count', info: { last_token_usage: { total_tokens: 150, input_tokens: 150, output_tokens: 0 } } } },
  ]);
  const scan = await scanCodexLedger(home);
  assert.equal(scan.records[0].total, 250);
});

test('pricing tiers classify the delta instead of cumulative session input', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'cumulative-tier.jsonl', [
    sessionMeta('tier-session'), turnContext('long-turn', 'gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:00Z', { total_tokens: 300000, input_tokens: 300000, output_tokens: 0 }),
    turnContext('small-turn', 'gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:01Z', { total_tokens: 300105, input_tokens: 300100, output_tokens: 5 }),
  ]);
  const scan = await scanCodexLedger(home);
  const smallTurn = scan.records.find((record) => record.total === 105);
  assert.deepEqual(smallTurn.pricing_tiers, {
    base: { net_new_input: 100, cache_read: 0, cache_write: 0, output: 5 },
    long: { net_new_input: 0, cache_read: 0, cache_write: 0, output: 0 },
  });
  assert.deepEqual(smallTurn.daily['2026-08-18'].pricing_tiers, smallTurn.pricing_tiers);
});

test('embedded session replays reset the baseline and last usage is fingerprint-deduped', async (t) => {
  const home = tempHome(t);
  const lastUsage = { input_tokens: 100, output_tokens: 0, cached_input_tokens: 0 };
  writeSession(home, 'parent-replay.jsonl', [
    sessionMeta('parent'), turnContext('parent-turn', 'gpt-5.6-sol'),
    { type: 'event_msg', timestamp: '2026-08-18T02:00:00Z', payload: { type: 'token_count', info: { last_token_usage: lastUsage } } },
    { type: 'event_msg', timestamp: '2026-08-18T02:00:01Z', payload: { type: 'token_count', info: { last_token_usage: lastUsage } } },
    sessionMeta('child'), turnContext('child-turn', 'gpt-5.6-sol'),
    { type: 'event_msg', timestamp: '2026-08-18T02:00:02Z', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 20, output_tokens: 0, cached_input_tokens: 0 } } } },
  ]);
  const scan = await scanCodexLedger(home);
  assert.equal(scan.records.length, 2);
  assert.equal(scan.summary.total, 120);
});

test('repeated metadata preserves cumulative baseline, active turn and model', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'resumed.jsonl', [
    sessionMeta('root'), turnContext('turn-a', 'gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:00Z', { input_tokens: 100, output_tokens: 10, cached_input_tokens: 80 }),
    sessionMeta('root'),
    tokenCount('2026-08-18T02:01:00Z', { input_tokens: 100, output_tokens: 10, cached_input_tokens: 80 }),
    tokenCount('2026-08-18T02:02:00Z', { input_tokens: 150, output_tokens: 20, cached_input_tokens: 100 }),
  ]);
  const scan = await scanCodexLedger(home);
  assert.equal(scan.summary.total, 170);
  assert.equal(scan.records.length, 1);
  assert.equal(scan.records[0].model, 'gpt-5.6-sol');
  assert.equal(scan.records[0].daily['2026-08-18'].total, 170);
});

test('fork copies share root and turn identities while retaining each new child turn', async (t) => {
  const home = tempHome(t);
  const meta = id => ({...sessionMeta(id), payload:{id, session_id:'root', forked_from_id:id==='root'?null:'root'}});
  const inherited = [meta('root'),turnContext('parent-turn','gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:00Z',{input_tokens:100,output_tokens:0})];
  writeSession(home,'parent.jsonl',inherited);
  writeSession(home,'child-a.jsonl',[meta('child-a'),...inherited,meta('child-a'),turnContext('child-a-turn','gpt-5.6-sol'),
    tokenCount('2026-08-18T03:00:00Z',{input_tokens:120,output_tokens:0})]);
  writeSession(home,'child-b.jsonl',[meta('child-b'),...inherited,meta('child-b'),turnContext('child-b-turn','gpt-5.6-sol'),
    tokenCount('2026-08-18T04:00:00Z',{input_tokens:130,output_tokens:0})]);
  const scan=await scanCodexLedger(home);
  assert.equal(scan.summary.total,150);
  assert.equal(scan.records.length,3);
});

test('a real cumulative counter reset still counts the new usage after repeated metadata', async (t) => {
  const home=tempHome(t);
  writeSession(home,'reset.jsonl',[sessionMeta('root'),turnContext('before','gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:00Z',{input_tokens:100,output_tokens:0}),sessionMeta('root'),
    tokenCount('2026-08-18T03:00:00Z',{input_tokens:0,output_tokens:0}),turnContext('after','gpt-5.6-sol'),
    tokenCount('2026-08-18T03:01:00Z',{input_tokens:25,output_tokens:0})]);
  const scan=await scanCodexLedger(home);
  assert.equal(scan.summary.total,125);
});

test('cache migration reparses a known good prefix after an interrupted append', async (t) => {
  const home=tempHome(t), name='migration.jsonl';
  writeTurn(home,name,'migrate','turn',100);
  await scanCodexLedger(home);
  const cachePath=path.join(home,'.tsalon','codex-session-cache-v5.json');
  const cache=JSON.parse(fs.readFileSync(cachePath,'utf8'));
  for(const file of Object.values(cache.files))file.needsReparse=true;
  fs.writeFileSync(cachePath,JSON.stringify(cache));
  fs.appendFileSync(path.join(home,'.codex','sessions','2026','08','18',name),'\n{"truncated":');
  const migrated=await scanCodexLedger(home);
  assert.equal(migrated.authoritative,true);
  assert.equal(migrated.summary.total,100);
  assert.equal(migrated.files.stale,1);
});

test('cache migration cannot publish a partial full sync when old records cannot be reparsed', async (t) => {
  const home=tempHome(t), name='migration.jsonl';
  writeTurn(home,name,'migrate','turn',100);
  await scanCodexLedger(home);
  const cachePath=path.join(home,'.tsalon','codex-session-cache-v5.json');
  const cache=JSON.parse(fs.readFileSync(cachePath,'utf8'));
  for(const file of Object.values(cache.files))file.needsReparse=true;
  fs.writeFileSync(cachePath,JSON.stringify(cache));
  fs.writeFileSync(path.join(home,'.codex','sessions','2026','08','18',name),'{broken');
  writeTurn(home,'healthy.jsonl','healthy','healthy-turn',20);
  const migrated=await scanCodexLedger(home);
  assert.equal(migrated.authoritative,false);
  assert.deepEqual(migrated.records,[]);
  const kept=JSON.parse(fs.readFileSync(cachePath,'utf8'));
  assert.ok(Object.values(kept.files).some(file=>file.needsReparse&&file.records[0].total===100));
});

test('long-context calls retain their model and use the long pricing tier', async (t) => {
  const home = tempHome(t);
  writeSession(home, 'long-context.jsonl', [
    sessionMeta('long-session'), turnContext('long-turn', 'gpt-5.6-sol'),
    tokenCount('2026-08-18T02:00:00Z', { total_tokens: 300005, input_tokens: 300000, output_tokens: 5 }),
  ]);
  const scan = await scanCodexLedger(home);
  assert.equal(scan.records[0].model, 'gpt-5.6-sol');
  assert.deepEqual(scan.records[0].pricing_tiers, {
    base: { net_new_input: 0, cache_read: 0, cache_write: 0, output: 0 },
    long: { net_new_input: 300000, cache_read: 0, cache_write: 0, output: 5 },
  });
});

test('embedded literal newlines in text events recover without skipping usage records', async (t) => {
  const home = tempHome(t), name = 'multiline.jsonl';
  writeTurn(home, name, 'multiline', 'turn-1', 100);
  const file = path.join(home, '.codex', 'sessions', '2026', '08', '18', name);
  fs.appendFileSync(file, '\n{"type":"response_item","payload":{"text":"first line\nsecond line"}}\n');
  fs.appendFileSync(file, '{"type":"compacted","payload":{"message":"summary first\nsummary second"}}\n');
  fs.appendFileSync(file, JSON.stringify(tokenCount('2026-08-18T03:00:00Z', {input_tokens:150,output_tokens:20,cached_input_tokens:20})) + '\n');
  const result = await scanCodexLedger(home);
  assert.equal(result.authoritative, true);
  assert.equal(result.files.skipped, 0);
  assert.equal(result.summary.total, 170);
});

test('fragmented numeric usage and truncated text remain invalid', async (t) => {
  for (const [name, broken] of [
    ['usage.jsonl','{"type":"event_msg","payload":{"type":"token_count","info":{"note":"bad\nline","total_token_usage":{"input_tokens":100,"output_tokens":0}}}}'],
    ['truncated.jsonl','{"type":"response_item","payload":{"text":"unfinished'],
  ]) {
    const home=tempHome(t);
    writeTurn(home,name,'broken','turn',100);
    fs.appendFileSync(path.join(home,'.codex','sessions','2026','08','18',name),'\n'+broken);
    const result=await scanCodexLedger(home);
    assert.equal(result.authoritative,false);
    assert.deepEqual(result.records,[]);
  }
});

test('fragment recovery bounds also apply to the final closing line', async (t) => {
  const home=tempHome(t), name='oversized.jsonl';
  writeTurn(home,name,'bounded','turn',100);
  fs.appendFileSync(path.join(home,'.codex','sessions','2026','08','18',name),
    '\n{"type":"response_item","payload":{"text":"first\n'+'x'.repeat(8*1024*1024)+'"}}');
  const result=await scanCodexLedger(home);
  assert.equal(result.authoritative,false);
  assert.deepEqual(result.records,[]);
});
