import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { getCodexTokens, mergeHistory, needsScheduleUpgrade, parseCliArgs, readSavedCredential, resolveOrCreateGuestCredential } from '../public/scripts/agent.mjs';

test('server-required schedule version upgrades only an already-installed legacy scheduler', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tsalon-schedule-version-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  // One-shot users without any installed scheduler must NEVER auto-install a daemon.
  assert.equal(needsScheduleUpgrade({ required_schedule_version: 4 }, home), false);
  fs.mkdirSync(path.join(home, '.tsalon'), { recursive: true });
  fs.writeFileSync(path.join(home, '.tsalon', 'schedule-v3'), '3');
  assert.equal(needsScheduleUpgrade({ required_schedule_version: 4 }, home), true);
  fs.writeFileSync(path.join(home, '.tsalon', 'schedule-v4'), '4');
  assert.equal(needsScheduleUpgrade({ required_schedule_version: 4 }, home), false);
});

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tsalon-agent-test-'));
}

test('Codex history attributes cumulative deltas to each event day', async (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.codex', 'sessions', '2026', '08', '18');
  fs.mkdirSync(dir, { recursive: true });
  const rows = [
    { type: 'session_meta', timestamp: '2026-08-18T00:00:00.000Z', payload: { id: 'session-history' } },
    { type: 'turn_context', timestamp: '2026-08-18T00:00:00.500Z', payload: { turn_id: 'turn-history', model: 'gpt-5.6-sol' } },
    {
      timestamp: '2026-08-18T02:00:00.000Z',
      payload: { type: 'token_count', info: { total_token_usage: {
        total_tokens: 100, input_tokens: 90, output_tokens: 10, cached_input_tokens: 60,
      } } },
    },
    {
      // 17:00 UTC is the next calendar day in Beijing.
      timestamp: '2026-08-18T17:00:00.000Z',
      payload: { type: 'token_count', info: { total_token_usage: {
        total_tokens: 250, input_tokens: 225, output_tokens: 25, cached_input_tokens: 180,
      } } },
    },
  ];
  fs.writeFileSync(path.join(dir, 'rollout.jsonl'), rows.map(JSON.stringify).join('\n'));

  const result = await getCodexTokens(home);
  assert.deepEqual(result.codex, {
    input_total: 225, net_new_input: 45, output: 25,
    cache_read: 180, cache_write: 0, total: 250, norm: 70,
  });
  assert.deepEqual(result.history['2026-08-18'].codex, {
    total: 100, raw_total: 100, in: 90, out: 10, cache_read: 60, cache_write: 0,
  });
  assert.deepEqual(result.history['2026-08-19'].codex, {
    total: 150, raw_total: 150, in: 135, out: 15, cache_read: 120, cache_write: 0,
  });
  assert.ok(fs.existsSync(path.join(home, '.tsalon', 'codex-session-cache-v5.json')));
  assert.deepEqual(await getCodexTokens(home), result);
});

test('CodexManager trusts total_tokens and does not add detail fields twice', async (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'Library', 'Application Support', 'com.codexmanager.desktop');
  fs.mkdirSync(dir, { recursive: true });
  const dbPath = path.join(dir, 'codexmanager.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE request_token_stats (
      actual_source_kind TEXT,
      created_at INTEGER,
      total_tokens INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      cached_input_tokens INTEGER,
      reasoning_output_tokens INTEGER
    );
  `);
  db.prepare('INSERT INTO request_token_stats VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    'openai_account',
    Math.floor(Date.parse('2026-08-18T02:00:00.000Z') / 1000),
    100,
    80,
    20,
    60,
    5,
  );
  db.close();

  const result = await getCodexTokens(home);
  assert.deepEqual(result.codex, {
    input_total: 80, net_new_input: 20, output: 20,
    cache_read: 60, cache_write: 0, total: 100, norm: 40,
  });
});

test('native Codex sessions suppress CodexManager openai_account mirrors', async (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sessionDir = path.join(home, '.codex', 'sessions', '2026', '08', '18');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'native.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-08-18T00:00:00Z', payload: { id: 'native' } }),
    JSON.stringify({ type: 'turn_context', timestamp: '2026-08-18T00:00:01Z', payload: { turn_id: 'native-turn', model: 'gpt-5.6-sol' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-08-18T02:00:00Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 100, input_tokens: 80, output_tokens: 20 } } } }),
  ].join('\n'));
  const managerDir = path.join(home, 'Library', 'Application Support', 'com.codexmanager.desktop');
  fs.mkdirSync(managerDir, { recursive: true });
  const db = new DatabaseSync(path.join(managerDir, 'codexmanager.db'));
  db.exec('CREATE TABLE request_token_stats (actual_source_kind TEXT, created_at INTEGER, total_tokens INTEGER, input_tokens INTEGER, output_tokens INTEGER, cached_input_tokens INTEGER, reasoning_output_tokens INTEGER)');
  db.prepare('INSERT INTO request_token_stats VALUES (?, ?, ?, ?, ?, ?, ?)').run('openai_account', 0, 999, 999, 0, 0, 0);
  db.close();

  const result = await getCodexTokens(home);
  assert.equal(result.codex.total, 100);
  assert.equal(result.codex_proxy.total, 0);
});

test('fallback-only CodexManager data stays on the legacy upload protocol', (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const managerDir = path.join(home, 'Library', 'Application Support', 'com.codexmanager.desktop');
  fs.mkdirSync(managerDir, { recursive: true });
  const db = new DatabaseSync(path.join(managerDir, 'codexmanager.db'));
  db.exec('CREATE TABLE request_token_stats (actual_source_kind TEXT, created_at INTEGER, total_tokens INTEGER, input_tokens INTEGER, output_tokens INTEGER, cached_input_tokens INTEGER, reasoning_output_tokens INTEGER)');
  db.prepare('INSERT INTO request_token_stats VALUES (?, ?, ?, ?, ?, ?, ?)').run('openai_account', 0, 100, 80, 20, 60, 0);
  db.close();

  const result = spawnSync(process.execPath, ['public/scripts/agent.mjs', '--token', 'test-token', '--dry-run', '--json'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_BINARY: path.join(home, 'missing-codex') },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  assert.equal(payload.data.codex.total, 100);
  assert.equal(payload.codex_ledger, undefined);
});

test('an authoritative empty native scan sends an empty v5 manifest and suppresses fallback', (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sessionDir = path.join(home, '.codex', 'sessions', '2026', '08', '18');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'zero-only.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-08-18T00:00:00Z', payload: { id: 'zero-session' } }),
    JSON.stringify({ type: 'turn_context', timestamp: '2026-08-18T00:00:01Z', payload: { turn_id: 'zero-turn', model: 'gpt-5.6-sol' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-08-18T00:00:02Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 0, output_tokens: 0 } } } }),
  ].join('\n'));
  const managerDir = path.join(home, 'Library', 'Application Support', 'com.codexmanager.desktop');
  fs.mkdirSync(managerDir, { recursive: true });
  const db = new DatabaseSync(path.join(managerDir, 'codexmanager.db'));
  db.exec('CREATE TABLE request_token_stats (actual_source_kind TEXT, created_at INTEGER, total_tokens INTEGER, input_tokens INTEGER, output_tokens INTEGER, cached_input_tokens INTEGER, reasoning_output_tokens INTEGER)');
  db.prepare('INSERT INTO request_token_stats VALUES (?, ?, ?, ?, ?, ?, ?)').run('openai_account', 0, 100, 80, 20, 60, 0);
  db.close();

  const result = spawnSync(process.execPath, ['public/scripts/agent.mjs', '--token', 'test-token', '--dry-run', '--json'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_BINARY: path.join(home, 'missing-codex') },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  assert.equal(payload.data.codex, undefined);
  assert.deepEqual(payload.codex_ledger.records, []);
  assert.equal(payload.codex_ledger.manifest_hash, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('a truncated native JSONL is non-authoritative and cannot publish a partial full sync', (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sessionDir = path.join(home, '.codex', 'sessions', '2026', '08', '18');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'concurrently-written.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-08-18T00:00:00Z', payload: { id: 'partial-session' } }),
    JSON.stringify({ type: 'turn_context', timestamp: '2026-08-18T00:00:01Z', payload: { turn_id: 'partial-turn', model: 'gpt-5.6-sol' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-08-18T00:00:02Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 10, output_tokens: 0 } } } }),
    '{"type":"event_msg","payload":',
  ].join('\n'));
  const managerDir = path.join(home, 'Library', 'Application Support', 'com.codexmanager.desktop');
  fs.mkdirSync(managerDir, { recursive: true });
  const db = new DatabaseSync(path.join(managerDir, 'codexmanager.db'));
  db.exec('CREATE TABLE request_token_stats (actual_source_kind TEXT, created_at INTEGER, total_tokens INTEGER, input_tokens INTEGER, output_tokens INTEGER, cached_input_tokens INTEGER, reasoning_output_tokens INTEGER)');
  db.prepare('INSERT INTO request_token_stats VALUES (?, ?, ?, ?, ?, ?, ?)').run('openai_account', 0, 100, 80, 20, 60, 0);
  db.close();

  const result = spawnSync(process.execPath, ['public/scripts/agent.mjs', '--token', 'test-token', '--dry-run', '--json'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_BINARY: path.join(home, 'missing-codex') },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  assert.equal(payload.codex_ledger, undefined);
  assert.equal(payload.data.codex.total, 100);
});

test('dry-run sends the v5 ledger at top level without session paths or text', (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sessionDir = path.join(home, '.codex', 'sessions', '2026', '08', '18');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'private-session.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-08-18T00:00:00Z', payload: { id: 'session-private', title: 'Private title' } }),
    JSON.stringify({ type: 'turn_context', timestamp: '2026-08-18T00:00:01Z', payload: { turn_id: 'turn-private', model: 'gpt-5.6-sol', prompt: 'Sensitive prompt text' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-08-18T02:00:00Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 100, input_tokens: 90, output_tokens: 10 } } } }),
  ].join('\n'));
  const result = spawnSync(process.execPath, ['public/scripts/agent.mjs', '--token', 'test-token', '--dry-run', '--json'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, HOME: home, USERPROFILE: home },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  assert.equal(payload.codex_ledger.version, 5);
  assert.equal(payload.data.ledger, undefined);
  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('private-session.jsonl'), false);
  assert.equal(serialized.includes('Private title'), false);
  assert.equal(serialized.includes('Sensitive prompt text'), false);
});

test('zero-login --dry-run prints clean receipt without --token, raw JSON, or fake cache savings', (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const sessionDir = path.join(home, '.codex', 'sessions', '2026', '08', '18');
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'receipt.jsonl'), [
    JSON.stringify({ type: 'session_meta', timestamp: '2026-08-18T00:00:00Z', payload: { id: 'session-receipt' } }),
    JSON.stringify({ type: 'turn_context', timestamp: '2026-08-18T00:00:01Z', payload: { turn_id: 'turn-receipt', model: 'gpt-5.6-sol' } }),
    JSON.stringify({ type: 'event_msg', timestamp: '2026-08-18T02:00:00Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 1_000_000, input_tokens: 900_000, output_tokens: 100_000, cached_input_tokens: 800_000 } } } }),
  ].join('\n'));

  const result = spawnSync(process.execPath, ['public/scripts/agent.mjs', '--dry-run'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_BINARY: path.join(home, 'missing-codex') },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /LOCAL AI TOKEN RECEIPT/);
  assert.match(result.stdout, /Nothing was uploaded or installed/);
  assert.doesNotMatch(result.stdout, /"codex_ledger"/);
  assert.doesNotMatch(result.stdout, /Cache Saved:\s+~\$/);
});

test('history merge keeps multiple tools on the same date and preserves model, models, and day_signature', () => {
  const target = {
    '2026-08-19': {
      codex: { total: 10, in: 8, out: 2, cache_read: 5, cache_write: 0 },
    },
  };
  mergeHistory(target, {
    '2026-08-19': {
      antigravity: {
        total: 100,
        raw_total: 100,
        in: 90,
        out: 10,
        cache_read: 70,
        cache_write: 0,
        model: 'gemini-4-neon',
        day_signature: 'a'.repeat(64),
        models: {
          'gemini-4-neon': { total: 60, raw_total: 60, norm: 20, in: 55, out: 5, cache_read: 40, cache_write: 0 },
          'gemini-4-carbon': { total: 40, raw_total: 40, norm: 10, in: 35, out: 5, cache_read: 30, cache_write: 0 },
        },
      },
    },
  });
  assert.equal(target['2026-08-19'].codex.total, 10);
  assert.equal(target['2026-08-19'].antigravity.total, 100);
  assert.equal(target['2026-08-19'].antigravity.model, 'gemini-4-neon');
  assert.equal(target['2026-08-19'].antigravity.day_signature, 'a'.repeat(64));
  assert.equal(target['2026-08-19'].antigravity.models['gemini-4-neon'].total, 60);
  assert.equal(target['2026-08-19'].antigravity.models['gemini-4-carbon'].total, 40);
});

test('token-free --join registers once, stores credentials privately, reuses profile, and never prints uploadToken', async (t) => {
  const home = tempHome();
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const parsed = parseCliArgs(['--join', '--name=Alex', '--host=https://example.test']);
  assert.equal(parsed.join, true);
  assert.equal(parsed.name, 'Alex');
  assert.equal(parsed.host, 'https://example.test');

  let guestCalls = 0;
  const secretToken = 'secret-guest-token-9999';
  const mockFetch = async () => {
    guestCalls += 1;
    return new Response(JSON.stringify({
      success: true,
      userId: 'guest_aabbccddeeff',
      name: 'Alex',
      uploadToken: secretToken,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const first = await resolveOrCreateGuestCredential({ home, host: 'https://example.test/', name: 'Alex', fetcher: mockFetch });
  assert.equal(guestCalls, 1);
  assert.equal(first.reused, false);
  assert.equal(first.userId, 'guest_aabbccddeeff');
  assert.equal(readSavedCredential(home, 'https://example.test')?.uploadToken, secretToken);

  // Second call for same host reuses existing credential without calling /api/rank/guest/ again
  const second = await resolveOrCreateGuestCredential({ home, host: 'https://example.test', name: 'OtherName', fetcher: mockFetch });
  assert.equal(guestCalls, 1);
  assert.equal(second.reused, true);
  assert.equal(second.userId, 'guest_aabbccddeeff');

  // End-to-end subprocess test against local mock server: verify uploadToken NEVER leaks to stdout/stderr
  let srvGuestCalls = 0;
  let srvUploadTokens = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/rank/guest/') {
      srvGuestCalls += 1;
      res.end(JSON.stringify({ success: true, userId: 'guest_112233445566', name: 'Alex', uploadToken: secretToken }));
      return;
    }
    if (req.url === '/api/rank/upload/') {
      const gunzipped = req.headers['content-encoding'] === 'gzip'
        ? (await import('node:zlib')).gunzipSync(raw).toString('utf8')
        : raw.toString('utf8');
      const body = JSON.parse(gunzipped);
      srvUploadTokens.push(body.token);
      res.end(JSON.stringify({ success: true, user_id: 'guest_112233445566', message: 'Tokens updated' }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const subHome = tempHome();
  t.after(() => fs.rmSync(subHome, { recursive: true, force: true }));
  const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const env = { ...process.env, HOME: subHome, USERPROFILE: subHome, CODEX_BINARY: path.join(subHome, 'missing-codex') };

  const runAgentAsync = (args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['public/scripts/agent.mjs', ...args], { cwd, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.once('error', reject);
    child.once('close', (status) => resolve({ status, stdout, stderr }));
  });

  const joinRun = await runAgentAsync(['--join', '--name=Alex', `--host=${baseUrl}`]);
  assert.equal(joinRun.status, 0, joinRun.stderr || joinRun.stdout);
  assert.equal(srvGuestCalls, 1);
  assert.deepEqual(srvUploadTokens, [secretToken]);
  assert.equal(joinRun.stdout.includes(secretToken), false, 'uploadToken must NEVER be echoed to stdout');
  assert.equal(joinRun.stderr.includes(secretToken), false, 'uploadToken must NEVER be echoed to stderr');
  assert.match(joinRun.stdout, /\/tokenrank\/user\/guest_112233445566\//);

  const syncRun = await runAgentAsync(['--sync', `--host=${baseUrl}`]);
  assert.equal(syncRun.status, 0, syncRun.stderr || syncRun.stdout);
  assert.equal(srvGuestCalls, 1, '--sync must reuse ~/.tsalon/credentials.json without re-registering');
  assert.deepEqual(srvUploadTokens, [secretToken, secretToken]);
  assert.equal(syncRun.stdout.includes(secretToken), false);
});
