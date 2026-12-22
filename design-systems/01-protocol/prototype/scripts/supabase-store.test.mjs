import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  SupabaseRestClient,
  sbClaimDeviceUploadWindow,
  sbCompleteDeviceUploadWindow,
  sbGetLeaderboard,
  sbGetOrCreateUploadToken,
  sbGetUserAnalytics,
  sbGetUserIdByToken,
  sbGetUserInfo,
  sbGetUserRankData,
  sbReadUploadParts,
  sbReadUploadReceipt,
  sbReleaseDeviceUploadWindow,
  sbSaveUserInfo,
  sbStageUploadPart,
  sbUpdateTokenUsage,
} from '../src/lib/supabase-store.ts';
import { beijingDateString } from '../src/lib/date.ts';

function sha(text) {
  return createHash('sha256').update(text).digest('hex');
}

function makeTurn({
  turnId,
  sessionId,
  day = '2026-12-10',
  model = 'gpt-5.4',
  netNew = 1000,
  cacheRead = 9000,
  output = 500,
  sourceKind,
}) {
  const input_total = netNew + cacheRead;
  const total = input_total + output;
  const norm = netNew + output;
  const pricing_tiers = {
    base: { net_new_input: netNew, cache_read: cacheRead, cache_write: 0, output },
    long: { net_new_input: 0, cache_read: 0, cache_write: 0, output: 0 },
  };
  return {
    turn_key: sha(`turn:${turnId}`),
    session_key: sha(`session:${sessionId}`),
    model,
    input_total,
    net_new_input: netNew,
    output,
    cache_read: cacheRead,
    cache_write: 0,
    total,
    norm,
    pricing_tiers,
    daily: {
      [day]: {
        input_total,
        net_new_input: netNew,
        output,
        cache_read: cacheRead,
        cache_write: 0,
        total,
        norm,
        pricing_tiers,
      },
    },
    ...(sourceKind ? { source_kind: sourceKind } : {}),
  };
}

function makeLedger(records) {
  return {
    version: 5,
    full_sync: true,
    manifest_hash: sha(records.map((r) => r.turn_key).sort().join('\n')),
    records,
  };
}

function createFakeSupabase() {
  const tables = {
    tr_users: [],
    tr_devices: [],
    tr_codex_turns: [],
    tr_daily_events: [],
    tr_codex_audits: [],
    tr_upload_quota: [],
    tr_upload_parts: [],
    tr_upload_receipts: [],
  };
  let dailyIdSeq = 1;

  const parseInList = (expr) => {
    const inner = expr.slice(1, -1);
    if (!inner) return [];
    const items = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch === '\\' && inQuotes && i + 1 < inner.length) {
        cur += inner[++i];
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        items.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    items.push(cur);
    return items;
  };

  const matchFilter = (row, key, rawExpr) => {
    const val = row[key];
    if (rawExpr.startsWith('eq.')) return String(val ?? '') === rawExpr.slice(3);
    if (rawExpr.startsWith('neq.')) return String(val ?? '') !== rawExpr.slice(4);
    if (rawExpr.startsWith('gt.')) {
      const rhs = rawExpr.slice(3);
      return Number.isFinite(Number(rhs)) ? Number(val) > Number(rhs) : String(val) > rhs;
    }
    if (rawExpr.startsWith('gte.')) return String(val) >= rawExpr.slice(4);
    if (rawExpr.startsWith('lte.')) return String(val) <= rawExpr.slice(4);
    if (rawExpr === 'is.null') return val === null || val === undefined;
    if (rawExpr.startsWith('in.')) {
      const allowed = parseInList(rawExpr.slice(3));
      return allowed.includes(String(val ?? ''));
    }
    return true;
  };

  const applyFilters = (rows, params) => rows.filter((row) => {
    for (const [key, expr] of params.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(key)) continue;
      if (!matchFilter(row, key, expr)) return false;
    }
    return true;
  });

  const fetcher = async (urlStr, init = {}) => {
    const url = new URL(urlStr);
    const method = (init.method || 'GET').toUpperCase();
    const restPath = url.pathname.replace(/^\/rest\/v1\//, '');
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const headers = init.headers || {};
    const prefer = String(headers.Prefer || headers.prefer || '');

    // RPC calls
    if (restPath.startsWith('rpc/')) {
      const fn = restPath.slice(4);
      if (fn === 'tr_claim_upload_window') {
        let row = tables.tr_upload_quota.find(
          (r) => r.user_id === body.p_user_id && r.device_hash === body.p_device_hash && r.beijing_day === body.p_day,
        );
        if (!row) {
          row = {
            user_id: body.p_user_id,
            device_hash: body.p_device_hash,
            beijing_day: body.p_day,
            success_count: 0,
            lock_owner: null,
            lock_expires_at: null,
          };
          tables.tr_upload_quota.push(row);
        }
        if (row.lock_owner && row.lock_expires_at > Date.now()) {
          return new Response(JSON.stringify({ claimed: false, reason: 'upload_in_flight', retry_after_seconds: 60 }), { status: 200 });
        }
        if (row.success_count >= body.p_daily_limit) {
          return new Response(JSON.stringify({ claimed: false, reason: 'daily_upload_limit', retry_after_seconds: body.p_day_ttl_sec }), { status: 200 });
        }
        row.lock_owner = body.p_owner;
        row.lock_expires_at = Date.now() + body.p_in_flight_sec * 1000;
        return new Response(JSON.stringify({ claimed: true, reason: null, retry_after_seconds: 0 }), { status: 200 });
      }
      if (fn === 'tr_complete_upload_window') {
        const row = tables.tr_upload_quota.find(
          (r) => r.user_id === body.p_user_id && r.device_hash === body.p_device_hash && r.lock_owner === body.p_owner,
        );
        if (!row) return new Response('false', { status: 200 });
        row.success_count += 1;
        row.lock_owner = null;
        row.lock_expires_at = null;
        if (body.p_batch_id && body.p_receipt) {
          tables.tr_upload_receipts = tables.tr_upload_receipts.filter(
            (r) => !(r.user_id === body.p_user_id && r.device_hash === body.p_device_hash && r.batch_id === body.p_batch_id),
          );
          tables.tr_upload_receipts.push({
            user_id: body.p_user_id,
            device_hash: body.p_device_hash,
            batch_id: body.p_batch_id,
            receipt: body.p_receipt,
            expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          });
          tables.tr_upload_parts = tables.tr_upload_parts.filter(
            (r) => !(r.user_id === body.p_user_id && r.device_hash === body.p_device_hash && r.batch_id === body.p_batch_id),
          );
        }
        return new Response('true', { status: 200 });
      }
      if (fn === 'tr_release_upload_window') {
        const row = tables.tr_upload_quota.find(
          (r) => r.user_id === body.p_user_id && r.device_hash === body.p_device_hash && r.lock_owner === body.p_owner,
        );
        if (row) {
          row.lock_owner = null;
          row.lock_expires_at = null;
        }
        return new Response(null, { status: 204 });
      }
      if (fn === 'tr_replace_codex_daily_events') {
        tables.tr_daily_events = tables.tr_daily_events.filter(
          (r) => !(r.user_id === body.p_user_id && r.source === 'codex-ledger-v5'),
        );
        for (const e of body.p_events || []) {
          tables.tr_daily_events.push({ id: dailyIdSeq++, user_id: body.p_user_id, ...e });
        }
        return new Response(null, { status: 204 });
      }
      if (fn === 'tr_replace_device_day_events') {
        const toolSet = new Set(body.p_tools || []);
        tables.tr_daily_events = tables.tr_daily_events.filter(
          (r) => !(r.user_id === body.p_user_id && r.device_id === body.p_device_id && r.day === body.p_day && toolSet.has(r.tool)),
        );
        for (const e of body.p_events || []) {
          tables.tr_daily_events.push({
            id: dailyIdSeq++,
            user_id: body.p_user_id,
            device_id: body.p_device_id,
            day: body.p_day,
            ...e,
          });
        }
        return new Response(null, { status: 204 });
      }
      return new Response(`Unknown rpc ${fn}`, { status: 404 });
    }

    const table = tables[restPath];
    if (!table) return new Response(`Unknown table ${restPath}`, { status: 404 });

    if (method === 'GET') {
      let rows = applyFilters(table, url.searchParams);
      const orderParam = url.searchParams.get('order');
      if (orderParam) {
        const parts = orderParam.split(',').map((s) => s.split('.'));
        rows = [...rows].sort((a, b) => {
          for (const [col, dir] of parts) {
            if (a[col] === b[col]) continue;
            const cmp = a[col] < b[col] ? -1 : 1;
            return dir === 'desc' ? -cmp : cmp;
          }
          return 0;
        });
      }
      const rangeHeader = headers.Range || headers.range;
      if (rangeHeader) {
        const [start, end] = String(rangeHeader).split('-').map(Number);
        rows = rows.slice(start, end + 1);
      }
      const limit = url.searchParams.get('limit');
      if (limit) rows = rows.slice(0, Number(limit));
      const selectParam = url.searchParams.get('select');
      const project = (r) => {
        if (!selectParam || selectParam === '*') return structuredClone(r);
        const cols = selectParam.split(',').map((c) => c.trim()).filter(Boolean);
        return Object.fromEntries(cols.map((c) => [c, structuredClone(r[c])]));
      };
      return new Response(JSON.stringify(rows.map(project)), { status: 200 });
    }

    if (method === 'POST') {
      const incoming = Array.isArray(body) ? body : [body];
      const conflictCols = (url.searchParams.get('on_conflict') || '').split(',').filter(Boolean);
      const ignoreDup = prefer.includes('ignore-duplicates');
      for (const item of incoming) {
        if (conflictCols.length) {
          const idx = table.findIndex((row) => conflictCols.every((col) => row[col] === item[col]));
          if (idx >= 0) {
            if (!ignoreDup) table[idx] = { ...table[idx], ...structuredClone(item) };
            continue;
          }
        }
        const row = structuredClone(item);
        if (restPath === 'tr_daily_events' && row.id === undefined) row.id = dailyIdSeq++;
        if (restPath === 'tr_users') {
          row.tokens ??= {};
          row.metrics_total ??= 0;
          row.metrics_norm ??= 0;
          row.metrics_cost ??= 0;
          row.upload_token ??= null;
        }
        table.push(row);
      }
      return new Response('', { status: 201 });
    }

    if (method === 'PATCH') {
      for (const row of applyFilters(table, url.searchParams)) {
        Object.assign(row, structuredClone(body));
      }
      return new Response(null, { status: 204 });
    }

    if (method === 'DELETE') {
      const toDelete = new Set(applyFilters(table, url.searchParams));
      tables[restPath] = table.filter((row) => !toDelete.has(row));
      return new Response(null, { status: 204 });
    }

    return new Response('Method not allowed', { status: 405 });
  };

  const client = new SupabaseRestClient({
    url: 'https://fake.supabase.co',
    serviceKey: 'fake-service-role-key',
    fetcher,
  });
  return { client, tables };
}

test('upload token creation, lookup, and user info updates preserve token', async () => {
  const { client } = createFakeSupabase();
  const tok1 = await sbGetOrCreateUploadToken(client, '1001');
  assert.ok(tok1.length > 10);
  assert.equal(await sbGetOrCreateUploadToken(client, '1001'), tok1);
  assert.equal(await sbGetUserIdByToken(client, tok1), '1001');

  await sbSaveUserInfo(client, '1001', { name: 'Black.', login: 'Blackdcp', image: 'https://example.com/a.png' });
  assert.equal(await sbGetOrCreateUploadToken(client, '1001'), tok1);
  assert.deepEqual(await sbGetUserInfo(client, '1001'), {
    name: 'Black.',
    login: 'Blackdcp',
    image: 'https://example.com/a.png',
  });
});

test('Codex v5 row-level merge preserves history, supersedes sqlite_fallback, and keeps codex_proxy separate', async () => {
  const { client, tables } = createFakeSupabase();
  const today = beijingDateString();

  const fallbackTurn = makeTurn({
    turnId: 'fallback-s1',
    sessionId: 'sess-1',
    day: '2026-12-08',
    netNew: 2000,
    cacheRead: 8000,
    output: 500,
    sourceKind: 'sqlite_fallback',
  });
  const realS2Turn = makeTurn({
    turnId: 'real-s2',
    sessionId: 'sess-2',
    day: '2026-12-09',
    netNew: 3000,
    cacheRead: 17000,
    output: 1000,
  });

  // First upload from Mac: sqlite_fallback for sess-1 + real turn for sess-2 + codex_proxy + cursor
  const res1 = await sbUpdateTokenUsage(
    client,
    '266657472',
    'lossettokihara-source',
    'https://avatars.githubusercontent.com/u/266657472',
    {
      codex_proxy: { total: 50000, in: 45000, out: 5000, cache_read: 30000, cache_write: 0 },
      cursor: { total: 10000, in: 9000, out: 1000, cache_read: 5000, cache_write: 0 },
    },
    'dev-mac',
    {
      codexLedger: makeLedger([fallbackTurn, realS2Turn]),
      historyCompleteTools: ['codex_proxy'],
      historyData: {
        [today]: {
          codex_proxy: { total: 50000, in: 45000, out: 5000, cache_read: 30000, cache_write: 0 },
        },
      },
    },
  );
  assert.equal(res1.codex?.turns, 2);
  assert.equal(res1.codex?.total, 10500 + 21000);
  assert.equal(tables.tr_codex_turns.length, 2);

  // Second upload from Windows: real JSONL turn for sess-1 (supersedes fallback!) + new today turn
  const realS1Turn = makeTurn({
    turnId: 'real-s1',
    sessionId: 'sess-1',
    day: '2026-12-08',
    netNew: 2500,
    cacheRead: 10000,
    output: 600,
  });
  const todayTurn = makeTurn({
    turnId: 'real-s3',
    sessionId: 'sess-3',
    day: today,
    netNew: 4000,
    cacheRead: 26000,
    output: 2000,
  });

  const res2 = await sbUpdateTokenUsage(
    client,
    '266657472',
    'lossettokihara-source',
    'https://avatars.githubusercontent.com/u/266657472',
    {
      // Mac's cursor had 10000; Windows has independent cursor 5000
      cursor: { total: 5000, in: 4500, out: 500, cache_read: 2000, cache_write: 0 },
    },
    'dev-win',
    {
      codexLedger: makeLedger([realS1Turn, todayTurn]),
    },
  );

  // Fallback for sess-1 must be deleted; real-s2 from Mac must be preserved!
  assert.equal(res2.codex?.turns, 3);
  assert.equal(tables.tr_codex_turns.length, 3);
  assert.ok(!tables.tr_codex_turns.some((r) => r.turn_key === fallbackTurn.turn_key));
  const expectedCodexTotal = (2500 + 10000 + 600) + (3000 + 17000 + 1000) + (4000 + 26000 + 2000);
  assert.equal(res2.codex?.total, expectedCodexTotal);

  const profile = await sbGetUserRankData(client, '266657472');
  assert.ok(profile);
  assert.equal(profile.tokens.codex.total, expectedCodexTotal);
  assert.equal(profile.tokens.codex_proxy.total, 50000);
  assert.equal(profile.tokens.cursor.total, 15000);
  assert.equal(profile.tokens.total, expectedCodexTotal + 50000 + 15000);

  // Case-insensitive name lookup
  const byName = await sbGetUserRankData(client, 'LOSSETTOKIHARA-SOURCE');
  assert.equal(byName?.userId, '266657472');

  // Leaderboard all & today
  const lbAll = await sbGetLeaderboard(client, 10, 'all', 'total');
  assert.equal(lbAll.length, 1);
  assert.equal(lbAll[0].metrics.total, expectedCodexTotal + 50000 + 15000);

  const lbToday = await sbGetLeaderboard(client, 10, 'today', 'total');
  assert.equal(lbToday.length, 1);
  assert.equal(lbToday[0].metrics.total, 50000 + 32000);

  // Analytics returns daily events across all days
  const analytics = await sbGetUserAnalytics(client, '266657472', 365);
  assert.ok(analytics.length >= 3);
});

test('upload cadence enforces in-flight lock, daily cap, and chunked parts + receipt idempotency', async () => {
  const { client } = createFakeSupabase();
  const now = Date.now();
  const batchId = 'a'.repeat(32);
  const turn = makeTurn({ turnId: 'part-1', sessionId: 'sess-p1' });

  await sbStageUploadPart(client, '1001', 'dev-1', { id: batchId, index: 0, count: 1, records: [turn] });

  const lease1 = await sbClaimDeviceUploadWindow(client, '1001', 'dev-1', now);
  assert.ok('owner' in lease1);

  // Concurrent attempt sees upload_in_flight
  const blocked = await sbClaimDeviceUploadWindow(client, '1001', 'dev-1', now);
  assert.equal('reason' in blocked && blocked.reason, 'upload_in_flight');

  const records = await sbReadUploadParts(client, '1001', 'dev-1', batchId, lease1.owner);
  assert.equal(records.length, 1);
  assert.equal(records[0].turn_key, turn.turn_key);

  const receipt = { success: true, message: 'Tokens updated' };
  await sbCompleteDeviceUploadWindow(client, '1001', 'dev-1', lease1, now, { batchId, value: receipt });
  assert.deepEqual(await sbReadUploadReceipt(client, '1001', 'dev-1', batchId), receipt);

  // Second upload succeeds, third hits daily_upload_limit
  const lease2 = await sbClaimDeviceUploadWindow(client, '1001', 'dev-1', now);
  assert.ok('owner' in lease2);
  await sbReleaseDeviceUploadWindow(client, '1001', 'dev-1', lease2);
  const lease2Retry = await sbClaimDeviceUploadWindow(client, '1001', 'dev-1', now);
  assert.ok('owner' in lease2Retry);
  await sbCompleteDeviceUploadWindow(client, '1001', 'dev-1', lease2Retry, now);

  const capped = await sbClaimDeviceUploadWindow(client, '1001', 'dev-1', now);
  assert.equal('reason' in capped && capped.reason, 'daily_upload_limit');
});

test('selectAllPages paginates beyond 1000 rows', async () => {
  const { client, tables } = createFakeSupabase();
  for (let i = 0; i < 1250; i++) {
    tables.tr_codex_turns.push({ user_id: 'u1', turn_key: `k${i}` });
  }
  const rows = await client.selectAllPages('tr_codex_turns?user_id=eq.u1');
  assert.equal(rows.length, 1250);
});

test('SupabaseRestClient omits Authorization Bearer for sb_secret_ keys and includes it for legacy JWTs', async () => {
  const seen = [];
  const spyFetch = async (_url, init) => {
    seen.push(init.headers);
    return new Response('[]', { status: 200 });
  };
  const modern = new SupabaseRestClient({ url: 'https://x.supabase.co', serviceKey: 'sb_secret_abc123', fetcher: spyFetch });
  await modern.select('tr_users?limit=1');
  assert.equal(seen[0].apikey, 'sb_secret_abc123');
  assert.equal(seen[0].Authorization, undefined);

  const legacy = new SupabaseRestClient({ url: 'https://x.supabase.co', serviceKey: 'eyJhbGciOi.eyJyb2xlIjo.sig123', fetcher: spyFetch });
  await legacy.select('tr_users?limit=1');
  assert.equal(seen[1].apikey, 'eyJhbGciOi.eyJyb2xlIjo.sig123');
  assert.equal(seen[1].Authorization, 'Bearer eyJhbGciOi.eyJyb2xlIjo.sig123');
});

test('multi-model Antigravity daily history splits into per-model events and populates 7d leaderboard model breakdown', async () => {
  const { client, tables } = createFakeSupabase();
  const today = beijingDateString();
  const sig = 'c'.repeat(64);
  await sbSaveUserInfo(client, 'guest_112233445566', { name: 'GuestTester', login: '', image: '/icon-512x512.png' });
  await sbUpdateTokenUsage(client, 'guest_112233445566', 'GuestTester', '/icon-512x512.png', {
    antigravity: {
      total: 1_000_000,
      raw_total: 1_000_000,
      in: 950_000,
      out: 50_000,
      cache_read: 800_000,
      cache_write: 0,
      model: 'gemini-4-neon',
      models: {
        'gemini-4-neon': { total: 600_000, in: 570_000, out: 30_000, cache_read: 480_000, cache_write: 0 },
        'gemini-4-carbon': { total: 400_000, in: 380_000, out: 20_000, cache_read: 320_000, cache_write: 0 },
      },
    },
  }, 'win-dev-1', {
    historyData: {
      [today]: {
        antigravity: {
          total: 1_000_000,
          raw_total: 1_000_000,
          in: 950_000,
          out: 50_000,
          cache_read: 800_000,
          cache_write: 0,
          model: 'gemini-4-neon',
          day_signature: sig,
          models: {
            'gemini-4-neon': { total: 600_000, in: 570_000, out: 30_000, cache_read: 480_000, cache_write: 0 },
            'gemini-4-carbon': { total: 400_000, in: 380_000, out: 20_000, cache_read: 320_000, cache_write: 0 },
          },
        },
      },
    },
    historyCompleteTools: ['antigravity'],
  });

  const agRows = tables.tr_daily_events.filter((r) => r.user_id === 'guest_112233445566' && r.tool === 'antigravity');
  assert.equal(agRows.length, 2, 'must emit separate daily rows for gemini-4-neon and gemini-4-carbon');
  const board7d = await sbGetLeaderboard(client, 10, '7d', 'total');
  assert.equal(board7d.length, 1);
  assert.equal(board7d[0].tokens.antigravity.total, 1_000_000);
  assert.equal(board7d[0].tokens.antigravity.models['gemini-4-neon'].total, 600_000);
  assert.equal(board7d[0].tokens.antigravity.models['gemini-4-carbon'].total, 400_000);
  assert.equal(board7d[0].activeDays, 1);
});
