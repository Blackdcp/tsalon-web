import assert from 'node:assert/strict';
import test from 'node:test';

import * as kvModule from '../src/lib/kv.ts';
import { readCodexLedgerView } from '../src/lib/codex-ledger.ts';
import { normalizeDeviceUpload, normalizeToolTokens } from '../src/lib/tokenrank-domain.mjs';
import { ledgerPayload, turnRecord } from './helpers/codex-fixtures.mjs';
import { FakeRedis } from './helpers/fake-redis.mjs';

test('busy token updates return a retryable conflict instead of a generic server error', async () => {
  const uploadErrors = await import('../src/lib/upload-error.ts').catch(() => ({}));
  assert.equal(typeof uploadErrors.classifyUploadError, 'function');
  assert.deepEqual(uploadErrors.classifyUploadError(new Error('Token update is busy; retry on the next agent run')), {
    status: 409,
    message: 'Another token upload is already running; retry shortly.',
    retryable: true,
  });
});

test('Redis maxmemory OOM returns a retryable 503 with a readable agent message', async () => {
  const { classifyUploadError } = await import('../src/lib/upload-error.ts');
  const cause = new Error("OOM command not allowed when used memory > 'maxmemory'.");
  const error = new Error('Redis pipeline failed', { cause });

  assert.deepEqual(classifyUploadError(error), {
    status: 503,
    message: 'Token storage is temporarily full; retry shortly',
    code: 'redis_oom',
    retryable: true,
  });
});

test('legacy Codex raw_total becomes main total instead of cache-subtracted total', () => {
  const normalized = normalizeToolTokens('codex', {
    total: 6_089_897,
    raw_total: 185_053_353,
    in: 184_486_751,
    out: 566_602,
    cache_read: 178_963_456,
    cache_write: 0,
  });

  assert.equal(normalized.total, 185_053_353);
  assert.equal(normalized.norm, 6_089_897);
});

test('v5 device data removes legacy Codex snapshot while preserving codex_proxy and Claude', () => {
  const input = {
    codex: { total: 100, raw_total: 100 },
    codex_proxy: { total: 50, raw_total: 50 },
    claude: { total: 20, raw_total: 20 },
  };

  const normalized = normalizeDeviceUpload(input, { hasCodexLedger: true });

  assert.equal(normalized.codex, undefined);
  assert.equal(normalized.codex_proxy.total, 50);
  assert.ok(normalized.claude);
});

test('v4 upload stores raw_total as the main Codex total and derived norm', async () => {
  const redis = new FakeRedis();

  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    codex: {
      total: 6_089_897,
      raw_total: 185_053_353,
      in: 184_486_751,
      out: 566_602,
      cache_read: 178_963_456,
      cache_write: 0,
    },
  }, 'legacy-mac');

  const device = JSON.parse(await redis.get('user:u1:device:legacy-mac:data'));
  const profile = JSON.parse(await redis.get('user:u1:data'));
  assert.equal(device.tokens.codex.total, 185_053_353);
  assert.equal(device.tokens.codex.norm, 6_089_897);
  assert.equal(profile.tokens.codex.total, 185_053_353);
  assert.equal(profile.tokens.codex.norm, 6_089_897);
});

test('Claude upload prices both lifetime profile and canonical history event', async () => {
  const redis = new FakeRedis();
  const claude = { total: 1_000_000, cache_read: 400_000, cache_write: 0 };

  await kvModule.updateTokenUsageWithRedis(redis, 'claude-user', 'Claude User', '', { claude }, 'mac', {
    historyData: { '2026-08-18': { claude } },
    historyCompleteTools: ['claude'],
  });

  const profile = JSON.parse(await redis.get('user:claude-user:data'));
  const [eventJson] = await redis.lrange('user:claude-user:timeseries:2026-08-18', 0, -1);
  const event = JSON.parse(eventJson);
  assert.equal(profile.metrics.norm, 600_000);
  assert.equal(profile.metrics.cost, 3.12);
  assert.equal(event.normTokens, 600_000);
  assert.equal(event.costUsd, 3.12);
  assert.equal(event.pricingEstimated, true);
});

test('v5 migration removes only the uploading device legacy Codex and injects canonical totals once', async () => {
  const redis = new FakeRedis();
  await redis.set('user:u1:device:mac:data', JSON.stringify({ tokens: {
    codex: { total: 100, raw_total: 100 },
    codex_proxy: { total: 50, raw_total: 50 },
    claude: { total: 10, raw_total: 10 },
  } }));
  await redis.set('user:u1:device:windows:data', JSON.stringify({ tokens: {
    codex: { total: 40, raw_total: 40 },
  } }));
  const payload = ledgerPayload([turnRecord('canonical', 110)]);

  const first = await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    codex: { total: 200, raw_total: 200 },
    codex_proxy: { total: 80, raw_total: 80 },
    claude: { total: 20, raw_total: 20 },
  }, 'mac', { codexLedger: payload });
  const firstDevice = JSON.parse(await redis.get('user:u1:device:mac:data'));
  const firstProfile = JSON.parse(await redis.get('user:u1:data'));

  assert.equal(firstDevice.tokens.codex, undefined);
  assert.equal(firstDevice.tokens.codex_proxy.total, 80);
  assert.equal(firstDevice.tokens.claude.total, 20);
  assert.equal(firstProfile.tokens.codex.total, 150);
  assert.equal(firstProfile.tokens.codex.norm, 150);
  assert.equal(firstProfile.tokens.codex.turns, 1);
  assert.equal(firstProfile.tokens.codex_proxy.total, 80);
  assert.equal(firstProfile.tokens.total, 250);
  assert.deepEqual(first, {
    codex: { total: 110, norm: 110, cost: 0.00044, turns: 1 },
    pricing_snapshot_date: '2026-08-26',
  });

  const second = await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    claude: { total: 20, raw_total: 20 },
  }, 'mac', { codexLedger: payload });
  const secondProfile = JSON.parse(await redis.get('user:u1:data'));
  assert.equal(secondProfile.tokens.codex.total, 150);
  assert.equal(secondProfile.tokens.codex.turns, 1);
  assert.equal(secondProfile.tokens.codex_proxy.total, 80);
  assert.deepEqual(second, first);
  assert.equal(redis.sortedSets.get('leaderboard:total').get('u1'), 250);

  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    codex: { total: 50, raw_total: 50 },
  }, 'windows');
  const legacyProfile = JSON.parse(await redis.get('user:u1:data'));
  assert.equal(legacyProfile.tokens.codex.total, 160);
  assert.equal(legacyProfile.tokens.codex.turns, 1);
  assert.equal(redis.sortedSets.get('leaderboard:total').get('u1'), 260);
});

test('malformed v5 fails before device and profile mutation and releases the update lock', async () => {
  const redis = new FakeRedis();
  await redis.set('user:u1:device:mac:codex-ledger-version', '5');
  const malformed = { ...ledgerPayload([turnRecord('bad', 10)]), manifest_hash: '0'.repeat(64) };

  await assert.rejects(
    kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
      claude: { total: 20, raw_total: 20 },
    }, 'mac', { codexLedger: malformed }),
    /Invalid Codex ledger payload/,
  );

  assert.equal(await redis.get('user:u1:device:mac:data'), null);
  assert.equal(await redis.get('user:u1:data'), null);
  assert.equal(await redis.get('user:u1:update-lock'), null);
  assert.equal(await redis.get('user:u1:device:mac:codex-ledger-version'), '5');
  assert.equal(redis.sortedSets.has('leaderboard:total'), false);
});

test('persisted v5 marker prevents the same device from reintroducing legacy Codex', async () => {
  const redis = new FakeRedis();
  const payload = ledgerPayload([turnRecord('durable-migration', 110)]);

  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    codex: { total: 200, raw_total: 200 },
    claude: { total: 10, raw_total: 10 },
  }, 'mac', { codexLedger: payload });

  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    codex: { total: 200, raw_total: 200 },
    codex_proxy: { total: 80, raw_total: 80 },
    claude: { total: 20, raw_total: 20 },
  }, 'mac', {
    historyData: {
      '2026-08-18': {
        codex: { total: 100, raw_total: 100 },
        codex_proxy: { total: 40, raw_total: 40 },
        claude: { total: 7, raw_total: 7 },
      },
    },
    historyCompleteTools: ['codex', 'codex_proxy', 'claude'],
  });

  const device = JSON.parse(await redis.get('user:u1:device:mac:data'));
  const profile = JSON.parse(await redis.get('user:u1:data'));
  const keys = (await redis.scan('0', 'MATCH', 'user:u1:timeseries:*'))[1];
  const events = (await Promise.all(keys.map((key) => redis.lrange(key, 0, -1))))
    .flat().map(JSON.parse);

  assert.equal(device.tokens.codex, undefined);
  assert.equal(device.tokens.codex_proxy.total, 80);
  assert.equal(device.tokens.claude.total, 20);
  assert.equal(profile.tokens.codex.total, 110);
  assert.equal(profile.tokens.codex_proxy.total, 80);
  assert.equal(profile.tokens.claude.total, 20);
  assert.equal(profile.tokens.total, 210);
  assert.equal(redis.sortedSets.get('leaderboard:total').get('u1'), 210);
  assert.equal(events.filter((event) => event.tool === 'codex'
    && event.source !== 'codex-ledger-v5').length, 0);
  assert.equal(events.filter((event) => event.tool === 'codex_proxy'
    && event.source === 'agent-history-v2').length, 1);
  assert.equal((await readCodexLedgerView(redis, 'u1')).state.devices.mac.version, 5);
  assert.equal(await redis.get('user:u1:update-lock'), null);
});

test('aggregation ignores stale legacy Codex snapshots from every marked v5 device while preserving codex_proxy', async () => {
  const redis = new FakeRedis();
  const payload = ledgerPayload([turnRecord('canonical-before-stale-snapshot', 110)]);
  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    claude: { total: 10, raw_total: 10 },
  }, 'mac', { codexLedger: payload });

  await redis.set('user:u1:device:mac:data', JSON.stringify({ tokens: {
    codex: { total: 200, raw_total: 200 },
    codex_proxy: { total: 80, raw_total: 80 },
    claude: { total: 10, raw_total: 10 },
  } }));

  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    codex: { total: 40, raw_total: 40 },
  }, 'windows');

  const profile = JSON.parse(await redis.get('user:u1:data'));
  assert.equal(profile.tokens.codex.total, 150);
  assert.equal(profile.tokens.codex_proxy.total, 80);
  assert.equal(profile.tokens.claude.total, 10);
  assert.equal(profile.tokens.total, 240);
  assert.equal(redis.sortedSets.get('leaderboard:total').get('u1'), 240);
});

test('persisted marker read errors release the update lock before mutation', async () => {
  class MarkerReadFailureRedis extends FakeRedis {
    async get(key) {
      if (key === 'user:u1:device:mac:codex-ledger-version') {
        throw new Error('Injected marker read failure');
      }
      return super.get(key);
    }
  }
  const redis = new MarkerReadFailureRedis();

  await assert.rejects(
    kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
      claude: { total: 20, raw_total: 20 },
    }, 'mac'),
    /Injected marker read failure/,
  );

  assert.equal(await redis.get('user:u1:device:mac:data'), null);
  assert.equal(await redis.get('user:u1:data'), null);
  assert.equal(await redis.get('user:u1:update-lock'), null);
});

test('legacy device snapshot healing excludes and cleans every marked v5 device', async () => {
  const redis = new FakeRedis();
  const payload = ledgerPayload([turnRecord('cross-device-snapshot-healing', 110)]);
  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    claude: { total: 10, raw_total: 10 },
  }, 'device-a', { codexLedger: payload });

  await redis.set('user:u1:device:device-a:snap:2026-08-16', JSON.stringify({
    date: '2026-08-16', total: 100,
  }));
  await redis.set('user:u1:device:device-a:snap:2026-08-17', JSON.stringify({
    date: '2026-08-17', total: 150,
  }));
  await redis.rpush('user:u1:timeseries:2026-08-18',
    JSON.stringify({ tool: 'codex', deviceId: 'device-a', tokens: 50, source: 'snapshot-delta' }),
    JSON.stringify({ tool: 'codex', deviceId: 'device-b', tokens: 7, source: 'snapshot-delta' }),
    JSON.stringify({ tool: 'claude', deviceId: 'device-a', tokens: 3, source: 'manual' }),
    JSON.stringify({ tool: 'codex', deviceId: 'device-a', tokens: 9, source: 'manual' }),
  );

  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    cursor: { total: 20, raw_total: 20 },
  }, 'device-b');

  const snapshotKeys = (await redis.scan('0', 'MATCH', 'user:u1:device:*:snap:*'))[1];
  const timeseriesKeys = (await redis.scan('0', 'MATCH', 'user:u1:timeseries:*'))[1];
  const events = (await Promise.all(timeseriesKeys.map((key) => redis.lrange(key, 0, -1))))
    .flat().map(JSON.parse);
  const profile = JSON.parse(await redis.get('user:u1:data'));

  assert.deepEqual(snapshotKeys.filter((key) => key.includes(':device-a:')), []);
  assert.equal(snapshotKeys.some((key) => key.includes(':device-b:')), true);
  assert.equal(events.filter((event) => event.deviceId === 'device-a'
    && event.tool === 'codex' && event.source === 'snapshot-delta').length, 0);
  assert.equal(events.filter((event) => event.deviceId === 'device-b'
    && event.tool === 'codex' && event.source === 'snapshot-delta').length, 1);
  assert.equal(events.filter((event) => event.deviceId === 'device-a'
    && event.tool === 'claude' && event.source === 'manual').length, 1);
  assert.equal(events.filter((event) => event.deviceId === 'device-a'
    && event.tool === 'codex' && event.source === 'manual').length, 1);
  assert.equal(profile.tokens.codex.total, 110);
  assert.equal(profile.tokens.claude.total, 10);
  assert.equal(profile.tokens.cursor.total, 20);
  assert.equal(profile.tokens.total, 140);
  assert.equal(redis.sortedSets.get('leaderboard:total').get('u1'), 140);
  assert.equal(await redis.get('user:u1:update-lock'), null);
});

test('marked snapshot cleanup failures preserve the profile and release the update lock', async () => {
  class SnapshotCleanupFailureRedis extends FakeRedis {
    failSnapshotCleanup = false;

    async del(...keys) {
      if (this.failSnapshotCleanup && keys.some((key) => key.includes(':device-a:snap:'))) {
        throw new Error('Injected snapshot cleanup failure');
      }
      return super.del(...keys);
    }
  }
  const redis = new SnapshotCleanupFailureRedis();
  const originalProfile = JSON.stringify({ userId: 'u1', tokens: { total: 999 } });
  await redis.set('user:u1:data', originalProfile);
  await redis.set('user:u1:device:device-a:codex-ledger-version', '5');
  await redis.set('user:u1:device:device-a:snap:2026-08-16', JSON.stringify({
    date: '2026-08-16', total: 100,
  }));
  redis.failSnapshotCleanup = true;

  await assert.rejects(
    kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
      cursor: { total: 20, raw_total: 20 },
    }, 'device-b'),
    /Injected snapshot cleanup failure/,
  );

  assert.equal(await redis.get('user:u1:data'), originalProfile);
  assert.notEqual(await redis.get('user:u1:device:device-a:snap:2026-08-16'), null);
  assert.equal(await redis.get('user:u1:update-lock'), null);
});

test('failed stale-event cleanup retains marked snapshots for retry', async () => {
  class TimeseriesCleanupFailureRedis extends FakeRedis {
    failTimeseriesCleanup = false;

    async del(...keys) {
      if (this.failTimeseriesCleanup && keys.some((key) => key.startsWith('user:u1:timeseries:'))) {
        throw new Error('Injected timeseries cleanup failure');
      }
      return super.del(...keys);
    }
  }
  const redis = new TimeseriesCleanupFailureRedis();
  const originalProfile = JSON.stringify({ userId: 'u1', tokens: { total: 999 } });
  const snapshotKey = 'user:u1:device:device-a:snap:2026-08-16';
  await redis.set('user:u1:data', originalProfile);
  await redis.set('user:u1:device:device-a:codex-ledger-version', '5');
  await redis.set(snapshotKey, JSON.stringify({ date: '2026-08-16', total: 100 }));
  await redis.rpush('user:u1:timeseries:2026-08-18', JSON.stringify({
    tool: 'codex', deviceId: 'device-a', tokens: 50, source: 'snapshot-delta',
  }));
  redis.failTimeseriesCleanup = true;

  await assert.rejects(
    kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
      cursor: { total: 20, raw_total: 20 },
    }, 'device-b'),
    /Injected timeseries cleanup failure/,
  );

  assert.equal(await redis.get('user:u1:data'), originalProfile);
  assert.notEqual(await redis.get(snapshotKey), null);
  assert.equal(await redis.get('user:u1:update-lock'), null);
});

test('snapshot migration preserves device ids containing the snap delimiter', async () => {
  const redis = new FakeRedis();
  const migratedDeviceId = 'device:snap:legacy';
  const markerKey = `user:u1:device:${migratedDeviceId}:codex-ledger-version`;
  await redis.set(markerKey, '5');
  await redis.set(`user:u1:device:${migratedDeviceId}:snap:2026-08-16`, JSON.stringify({
    date: '2026-08-16', total: 100,
  }));
  await redis.set(`user:u1:device:${migratedDeviceId}:snap:2026-08-17`, JSON.stringify({
    date: '2026-08-17', total: 150,
  }));
  await redis.rpush('user:u1:timeseries:2026-08-18', JSON.stringify({
    tool: 'codex', deviceId: migratedDeviceId, tokens: 50, source: 'snapshot-delta',
  }));

  await kvModule.updateTokenUsageWithRedis(redis, 'u1', 'User', '', {
    cursor: { total: 20, raw_total: 20 },
  }, 'device-b');

  const deviceKeys = (await redis.scan('0', 'MATCH', 'user:u1:device:*'))[1];
  const genuineSnapshotKeys = deviceKeys.filter((key) => /:snap:\d{4}-\d{2}-\d{2}$/.test(key));
  const timeseriesKeys = (await redis.scan('0', 'MATCH', 'user:u1:timeseries:*'))[1];
  const events = (await Promise.all(timeseriesKeys.map((key) => redis.lrange(key, 0, -1))))
    .flat().map(JSON.parse);

  assert.deepEqual(genuineSnapshotKeys.filter((key) => key.includes(migratedDeviceId)), []);
  assert.equal(await redis.get(markerKey), '5');
  assert.equal(events.filter((event) => event.source === 'snapshot-delta').length, 0);
  assert.equal(await redis.get('user:u1:update-lock'), null);
});
