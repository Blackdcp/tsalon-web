import Redis from 'ioredis';
import {
  readCodexLedgerTimeseries,
  readCodexLedgerView,
  readCodexRankView,
  replaceRedisList,
  syncCodexLedger,
  type CodexLedgerPayload,
  type RedisCommitOperations,
  type CodexRankView,
} from './codex-ledger.ts';
import { cachedRankRows, RANK_DATA_REVISION_KEY } from './rank-cache.ts';
import { beijingDateString, beijingDateNDaysAgo } from './date.ts';
import { PRICING_SNAPSHOT_DATE, normalizeModelId } from './token-pricing.mjs';
import {
  aggregateRankEvents,
  dedupSignaturesOverlap,
  expandDailyHistoryEvents,
  normalizeDeviceUpload,
  normalizeToolTokens,
  rankMetricsFromTokens,
  sortRankRows,
} from './tokenrank-domain.mjs';
import {
  getSupabaseClient,
  sbGetLeaderboard,
  sbGetOrCreateUploadToken,
  sbGetUserAnalytics,
  sbGetUserIdByToken,
  sbGetUserInfo,
  sbGetUserRankData,
  sbSaveUserInfo,
  sbUpdateTokenUsage,
} from './supabase-store.ts';

// Fallback for development if no REDIS_URL is provided, or throw
const redisUrl = process.env.REDIS_URL || '';
export const kv = redisUrl ? new Redis(redisUrl) : null;

export function isStorageConfigured(): boolean {
  return Boolean(getSupabaseClient() || kv);
}

export async function saveUserInfo(
  userId: string,
  info: { name: string; login?: string; image?: string },
): Promise<void> {
  const sb = getSupabaseClient();
  if (sb) {
    await sbSaveUserInfo(sb, userId, info);
    return;
  }
  if (kv) {
    await kv.set(`user:${userId}:info`, JSON.stringify(info));
  }
}

export async function getUserInfo(
  userId: string,
): Promise<{ name?: string; login?: string; image?: string } | null> {
  const sb = getSupabaseClient();
  if (sb) return sbGetUserInfo(sb, userId);
  if (!kv) return null;
  const raw = await kv.get(`user:${userId}:info`);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export interface UserRankData {
  userId: string;
  name: string;
  image: string;
  tokens: Record<string, any>;
  metrics: Record<RankMetric, number>;
  activeDays?: number;
  updatedAt: string;
  createdAt?: string;
}

export type RankMetric = 'total' | 'norm' | 'cost';

export interface TimeseriesEvent {
  timestamp: number;
  tool: string;
  model: string;
  tokens: number;
  rawTokens?: number;
  inTokens?: number;
  outTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  cacheHit: boolean;
  deviceId?: string;
  source?: string;
  normTokens?: number;
  costUsd?: number;
  pricingEstimated?: boolean;
  pricingSnapshotDate?: string;
  daySignature?: string;
}

export type CodexAccountAudit = Record<string, unknown>;

export interface TokenUpdateOptions {
  historyData?: Record<string, Record<string, any>> | null;
  historyCompleteTools?: string[];
  codexLedger?: CodexLedgerPayload | null;
  accountAudit?: CodexAccountAudit | null;
}

export interface TokenUpdateResult {
  codex: { total: number; norm: number; cost: number; turns: number } | null;
  pricing_snapshot_date: string;
}


export async function getOrCreateUploadToken(userId: string): Promise<string> {
  const sb = getSupabaseClient();
  if (sb) return sbGetOrCreateUploadToken(sb, userId);
  if (!kv) return 'mock-token-' + crypto.randomUUID();
  const existingToken = await kv.get(`user:${userId}:token`);
  if (existingToken) {
    return existingToken;
  }
  const newToken = crypto.randomUUID();
  await kv.set(`user:${userId}:token`, newToken);
  await kv.set(`token:${newToken}:userId`, userId);
  return newToken;
}

export async function getUserIdByToken(token: string): Promise<string | null> {
  const sb = getSupabaseClient();
  if (sb) return sbGetUserIdByToken(sb, token);
  if (!kv) return 'mock-user-123';
  return kv.get(`token:${token}:userId`);
}

// Non-blocking key discovery (replaces kv.keys, which is O(N) and blocks Redis
// on large datasets). Iterates with SCAN and collects every matching key.
export async function scanKeys(pattern: string): Promise<string[]> {
  if (!kv) return [];
  return scanRedisKeys(kv, pattern);
}

async function scanRedisKeys(redis: any, pattern: string): Promise<string[]> {
  const found: string[] = [];
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
    cursor = next;
    found.push(...keys);
  } while (cursor !== '0');
  return found;
}

const RENEW_UPDATE_LOCK_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end";
const RELEASE_UPDATE_LOCK_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
const COMMIT_UPDATE_SCRIPT = `
if redis.call('get', KEYS[1]) ~= ARGV[1] then return 0 end
local operations = cjson.decode(ARGV[2])
for _, pair in ipairs(operations.renames or {}) do redis.call('rename', pair[1], pair[2]) end
for _, key in ipairs(operations.deletes or {}) do redis.call('del', key) end
for _, pair in ipairs(operations.sets or {}) do redis.call('set', pair[1], pair[2]) end
for _, item in ipairs(operations.zadds or {}) do redis.call('zadd', item[1], item[2], item[3]) end
for _, item in ipairs(operations.rpushes or {}) do
  for _, value in ipairs(item[2]) do redis.call('rpush', item[1], value) end
end
for _, key in ipairs(operations.persists or {}) do redis.call('persist', key) end
return 1
`;

export interface UserUpdateLeaseOptions {
  leaseMs?: number;
  attempts?: number;
  retryMs?: number;
}

export async function acquireUserUpdateLease(
  redis: any,
  userId: string,
  { leaseMs = 30_000, attempts = 40, retryMs = 100 }: UserUpdateLeaseOptions = {},
) {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 15
    || !Number.isSafeInteger(attempts) || attempts < 1
    || !Number.isSafeInteger(retryMs) || retryMs < 0) {
    throw new Error('Invalid token update lease options');
  }
  const lockKey = `user:${userId}:update-lock`;
  const ownerId = crypto.randomUUID();
  let locked = false;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const ok = await redis.set(lockKey, ownerId, 'PX', leaseMs, 'NX');
    if (ok === 'OK') { locked = true; break; }
    if (attempt + 1 < attempts && retryMs > 0) {
      await new Promise(resolve => setTimeout(resolve, retryMs));
    }
  }
  if (!locked) throw new Error('Token update is busy; retry on the next agent run');

  let stopped = false;
  let lost = false;
  let released = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<any> = Promise.resolve();
  const intervalMs = Math.max(5, Math.floor(leaseMs / 3));
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => {
      if (stopped) return;
      inFlight = Promise.resolve(redis.eval(RENEW_UPDATE_LOCK_SCRIPT, 1, lockKey, ownerId, leaseMs));
      void inFlight.then((renewed) => {
        if (renewed !== 1) { lost = true; stopped = true; }
      }).catch(() => {
        lost = true;
        stopped = true;
      }).finally(schedule);
    }, intervalMs);
  };
  schedule();

  return {
    lockKey,
    ownerId,
    async commit(operations: RedisCommitOperations) {
      if (lost) throw new Error('Token update lease lost');
      const committed = await redis.eval(
        COMMIT_UPDATE_SCRIPT,
        1,
        lockKey,
        ownerId,
        JSON.stringify({ ...operations, sets: [...(operations.sets ?? []), [RANK_DATA_REVISION_KEY, crypto.randomUUID()]] }),
      );
      if (committed !== 1) {
        lost = true;
        stopped = true;
        if (timer) clearTimeout(timer);
        throw new Error('Token update lease lost');
      }
    },
    async release() {
      if (released) return;
      released = true;
      stopped = true;
      if (timer) clearTimeout(timer);
      try { await inFlight; } catch { /* release still checks the owner */ }
      await redis.eval(RELEASE_UPDATE_LOCK_SCRIPT, 1, lockKey, ownerId);
    },
  };
}

export async function updateTokenUsage(
  userId: string,
  name: string,
  image: string,
  tokens: Record<string, any>,
  deviceId: string = 'default_device',
  optionsOrHistory: TokenUpdateOptions | Record<string, Record<string, any>> | null = {},
  legacyHistoryCompleteTools: string[] = [],
) {
  const sb = getSupabaseClient();
  if (sb) {
    const isOptions = optionsOrHistory !== null && typeof optionsOrHistory === 'object'
      && ['historyData', 'historyCompleteTools', 'codexLedger', 'accountAudit']
        .some((key) => Object.prototype.hasOwnProperty.call(optionsOrHistory, key));
    const options: TokenUpdateOptions = isOptions
      ? optionsOrHistory as TokenUpdateOptions
      : { historyData: optionsOrHistory as Record<string, Record<string, any>> | null, historyCompleteTools: legacyHistoryCompleteTools };
    return sbUpdateTokenUsage(sb, userId, name, image, tokens, deviceId, options);
  }
  return updateTokenUsageWithRedis(
    kv, userId, name, image, tokens, deviceId, optionsOrHistory, legacyHistoryCompleteTools,
  );
}

export async function updateTokenUsageWithRedis(
  redis: any,
  userId: string,
  name: string,
  image: string,
  tokens: Record<string, any>,
  deviceId: string = 'default_device',
  optionsOrHistory: TokenUpdateOptions | Record<string, Record<string, any>> | null = {},
  legacyHistoryCompleteTools: string[] = [],
) {
  const kv = redis;
  if (!kv) return;

  const isOptions = optionsOrHistory !== null && typeof optionsOrHistory === 'object'
    && ['historyData', 'historyCompleteTools', 'codexLedger', 'accountAudit']
      .some((key) => Object.prototype.hasOwnProperty.call(optionsOrHistory, key));
  const options: TokenUpdateOptions = isOptions
    ? optionsOrHistory as TokenUpdateOptions
    : { historyData: optionsOrHistory as Record<string, Record<string, any>> | null, historyCompleteTools: legacyHistoryCompleteTools };
  const historyData = options.historyData ?? null;
  const historyCompleteTools = options.historyCompleteTools ?? [];
  // Codex v5 ledger covers native ~/.codex sessions (`codex`) only;
  // `codex_proxy` (OpenCodex / CodexManager proxy traffic) stays independent.
  const isLegacyCodexTool = (tool: string) => tool === 'codex';
  const scanKeys = (pattern: string) => scanRedisKeys(kv, pattern);

  // Mac and Windows commonly upload on the same half-hour boundary. Serialize
  // per-user rebuilds so one device cannot overwrite the other device's list
  // rewrite. A crashed invocation self-recovers when the short TTL expires.
  // A large full sync has synchronous validation/compression phases during
  // which the heartbeat cannot run. Keep them fenced on slower cloud CPUs too.
  // A small upload from another device also rebuilds the existing large view.
  const updateLease = await acquireUserUpdateLease(kv, userId, { leaseMs: 120000 });

  try {
    let codexSummary: Record<string, any> | null = null;
    if (options.codexLedger) {
      codexSummary = await syncCodexLedger(kv, userId, deviceId, options.codexLedger, {
        commit: updateLease.commit,
      });
    }
    const codexView = await readCodexLedgerView(kv, userId);
    codexSummary ??= codexView.summary;
    const legacyCurrentDeviceVersion = !codexView.generation && !codexView.state.devices[deviceId]
      ? await kv.get(`user:${userId}:device:${deviceId}:codex-ledger-version`)
      : null;
    const excludesLegacyCodex = Boolean(options.codexLedger)
      || codexView.state.devices[deviceId]?.version === 5
      || legacyCurrentDeviceVersion === '5';
    const canonicalTurnCount = codexSummary
      ? Object.keys(codexView.turns).length
      : 0;

  const completeHistoryTools = new Set(
    historyCompleteTools.filter(t => /^[a-z0-9_+-]+$/i.test(t)
      && !(excludesLegacyCodex && isLegacyCodexTool(t))),
  );
  
  // Normalize incoming tokens to always be {total, in, out, cache_read, cache_write}
  const incomingTokens: Record<string, any> = normalizeDeviceUpload(tokens, {
    hasCodexLedger: excludesLegacyCodex,
  });

  // 0. Fetch previous device data to preserve history across partial scans & compute deltas
  const oldDeviceDataStr = await kv.get(`user:${userId}:device:${deviceId}:data`);
  const oldDeviceTokens: Record<string, any> = {};
  if (oldDeviceDataStr) {
    try {
      const parsed = JSON.parse(oldDeviceDataStr);
      if (parsed.tokens) {
        Object.assign(oldDeviceTokens, normalizeDeviceUpload(parsed.tokens, {
          hasCodexLedger: excludesLegacyCodex,
        }));
      }
    } catch(e) {}
  }

  // Merge non-Codex tools non-destructively: a transient partial scan (e.g.
  // missing path, unmounted drive, pruned logs) must not wipe previously
  // uploaded tool totals for this device.
  const normalizedTokens: Record<string, any> = { ...incomingTokens };
  for (const [tool, oldVal] of Object.entries(oldDeviceTokens)) {
    if (tool === 'total' || tool === 'history') continue;
    if (excludesLegacyCodex && isLegacyCodexTool(tool)) continue;
    const incomingVal = normalizedTokens[tool];
    if (!incomingVal || (Number(incomingVal.total) || 0) < (Number(oldVal.total) || 0)) {
      normalizedTokens[tool] = oldVal;
    }
  }

  // 1. Save data for THIS device
  const deviceTotal = Object.entries(normalizedTokens)
    .filter(([tool]) => tool !== 'total' && tool !== 'history')
    .reduce((acc, [, val]) => acc + (Number((val as any).total) || 0), 0);
  normalizedTokens['total'] = deviceTotal;

  const deviceData = {
    userId,
    name,
    image,
    tokens: normalizedTokens,
    updatedAt: new Date().toISOString()
  };

  await updateLease.commit({
    sets: [[`user:${userId}:device:${deviceId}:data`, JSON.stringify(deviceData)]],
  });

  const todayStr = beijingDateString();

  // Only clean legacy `codex` timeseries when a device has migrated to the
  // canonical v5 Codex ledger. For non-Codex complete-history tools (claude,
  // antigravity, codex_proxy), replace per-date in the history upsert loop
  // below so older dates from pruned local files are never wiped.
  if (excludesLegacyCodex) {
    const tsKeys = await scanKeys(`user:${userId}:timeseries:*`);
    for (const key of tsKeys) {
      const raw = await kv.lrange(key, 0, -1);
      const events = raw
        .map((s: any) => { try { return JSON.parse(s); } catch { return null; } })
        .filter(Boolean);
      const kept = events.filter((e: any) => {
        const tool = String(e.tool || '');
        return !(e.deviceId === deviceId && isLegacyCodexTool(tool));
      });
      if (kept.length === events.length) continue;
      await replaceRedisList(kv, key, kept.map((event: any) => JSON.stringify(event)), updateLease.commit);
    }
  }

  // 1.4 Keep a daily cumulative snapshot for diagnostics and as a compatibility
  // fallback for pre-v2 agents. V2 daily history comes from timestamped events.
  if (!excludesLegacyCodex) {
    const snapKey = `user:${userId}:device:${deviceId}:snap:${todayStr}`;
    await updateLease.commit({
      sets: [[snapKey, JSON.stringify({ date: todayStr, total: deviceTotal, updatedAt: new Date().toISOString() })]],
    });
  }

  // A snapshot belongs to its source device, so migration filtering must also
  // be per-device. Resolve all source markers in one batch, permanently remove
  // marked-device compatibility snapshots, and clean only the snapshot-derived
  // Codex events that those snapshots could have reintroduced.
  const snapshotPrefix = `user:${userId}:device:`;
  const snapshotKeyParts = (key: string): { deviceId: string; date: string } | null => {
    if (!key.startsWith(snapshotPrefix)) return null;
    const remainder = key.slice(snapshotPrefix.length);
    const separator = remainder.lastIndexOf(':snap:');
    if (separator <= 0) return null;
    const date = remainder.slice(separator + ':snap:'.length);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return { deviceId: remainder.slice(0, separator), date };
  };
  const snapKeysAll = (await scanKeys(`user:${userId}:device:*:snap:????-??-??`))
    .filter((key) => snapshotKeyParts(key) !== null);
  const snapshotDeviceId = (key: string) => snapshotKeyParts(key)?.deviceId || '';

  if (!excludesLegacyCodex) {
    const currentDeviceSnaps = snapKeysAll
      .filter((key) => snapshotDeviceId(key) === deviceId)
      .sort();
    const toDel = currentDeviceSnaps.slice(0, Math.max(0, currentDeviceSnaps.length - 120));
    if (toDel.length) {
      await updateLease.commit({ deletes: toDel });
    }
  }

  const snapshotDeviceIds = [...new Set(snapKeysAll.map(snapshotDeviceId).filter(Boolean))];
  const migratedSnapshotDevices = new Set(snapshotDeviceIds.filter((id) => codexView.state.devices[id]?.version === 5));
  const migratedSnapshotKeys = snapKeysAll.filter((key) => migratedSnapshotDevices.has(snapshotDeviceId(key)));

  if (migratedSnapshotDevices.size) {
    const tsKeys = await scanKeys(`user:${userId}:timeseries:*`);
    for (const key of tsKeys) {
      const raw = await kv.lrange(key, 0, -1);
      const events = raw
        .map((value: any) => { try { return JSON.parse(value); } catch { return null; } })
        .filter(Boolean);
      const kept = events.filter((event: any) => !(
        migratedSnapshotDevices.has(String(event.deviceId || ''))
        && isLegacyCodexTool(String(event.tool || ''))
        && event.source === 'snapshot-delta'
      ));
      if (kept.length === events.length) continue;
      await replaceRedisList(kv, key, kept.map((event: any) => JSON.stringify(event)), updateLease.commit);
    }
  }
  // Delete snapshots only after event cleanup succeeds. If either operation
  // fails, remaining snapshots retain the device IDs needed for a safe retry.
  if (migratedSnapshotKeys.length) {
    await updateLease.commit({ deletes: migratedSnapshotKeys });
  }
  const legacySnapshotKeys = snapKeysAll.filter((key) => !migratedSnapshotDevices.has(snapshotDeviceId(key)));

  // 1.5 Generate Timeseries Deltas
  const now = Date.now();

  const pendingRpushes: Array<[string, string[]]> = [];
  
  // ---------------------------------------------------------------------------
  // Daily timeseries strategy:
  //
  //  • V2 complete tools -> replace their entire device history with exact
  //    timestamp-derived daily values, including today. No statistical cap.
  //  • Legacy/history-less tools -> retain the cumulative-delta fallback so old
  //    clients keep working while they migrate.
  // ---------------------------------------------------------------------------
  const DAY_FLOOR = 850_000_000;

  const modelFor = (tool: string): string => {
    if (tool === 'cursor' || tool === 'codex' || tool === 'codex_proxy') return 'gpt-5.6-sol';
    if (tool === 'antigravity' || tool === 'gemini') return 'gemini-2.5-pro';
    if (tool === 'claude') return 'claude-3-5-sonnet';
    return 'unknown';
  };

  // median daily total across history (for the per-day cap); excludes today.
  const histDayTotals: number[] = [];
  if (historyData) {
    for (const toolsObj of Object.values(historyData)) {
      let day = 0;
      for (const [tool, v] of Object.entries(toolsObj as Record<string, any>)) {
        if (excludesLegacyCodex && isLegacyCodexTool(tool)) continue;
        const hv = typeof v === 'object' && v !== null ? (Number((v as any).total) || 0) : (Number(v) || 0);
        day += hv;
      }
      if (day > 0) histDayTotals.push(day);
    }
  }
  histDayTotals.sort((a, b) => a - b);
  const histMedian = histDayTotals.length ? histDayTotals[Math.floor(histDayTotals.length / 2)] : 0;
  // Complete v2 histories are authoritative raw-token readings. Statistical
  // caps silently discarded real cached-context usage, so caps remain only for
  // legacy agents that cannot rebuild their own history.
  const DAY_CAP = completeHistoryTools.size > 0
    ? Number.POSITIVE_INFINITY
    : (histMedian > 0 ? Math.max(3 * histMedian, DAY_FLOOR) : DAY_FLOOR);

  // --- Exact history (v2) or write-once past history (legacy) ---
  if (historyData) {
    for (const [dateStr, toolsObj] of Object.entries(historyData)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      if (completeHistoryTools.size === 0 && dateStr >= todayStr) continue;
      const rawKey = `user:${userId}:timeseries:${dateStr}`;
      const existing = await kv.lrange(rawKey, 0, -1);
      const existingEvents = existing
        .map((s: any) => { try { return JSON.parse(s); } catch { return null; } })
        .filter(Boolean);
      if (completeHistoryTools.size === 0 && existingEvents.some((e: any) => e.deviceId === deviceId)) continue;

      // Keep the replacement set and write loop strictly identical so an
      // excluded tool can never have its existing events deleted without being
      // re-written. Past dates for non-Codex tools are always upserted even if
      // the tool is not in completeHistoryTools; today is written here only for
      // complete-history tools (others are handled by the watermark delta loop).
      const isEligibleHistoryTool = (tool: string) => {
        if (tool === 'total' || tool === 'history') return false;
        if (excludesLegacyCodex && isLegacyCodexTool(tool)) return false;
        if (completeHistoryTools.size > 0 && !completeHistoryTools.has(tool) && dateStr >= todayStr) return false;
        return true;
      };
      const incomingTools = new Set(Object.keys(toolsObj).filter(isEligibleHistoryTool));
      if (incomingTools.size === 0) continue;
      // Replace only the incoming tools for this device; preserve other devices
      // and unrelated tools on the same date.
      const kept = existingEvents.filter((e: any) => !(
        e.deviceId === deviceId && incomingTools.has(String(e.tool || ''))
      ));
      const replacementValues = kept.map((event: any) => JSON.stringify(event));

      const outEvents: Array<{
        tool: string; tokens: number; rawTokens: number; normTokens: number;
        inTokens: number; outTokens: number; cacheReadTokens: number; cacheWriteTokens: number;
        costUsd: number; model: string; pricingEstimated: boolean; daySignature?: string;
      }> = [];
      for (const [tool, rawVal] of Object.entries(toolsObj as Record<string, any>)) {
        if (!incomingTools.has(tool)) continue;
        const expanded = expandDailyHistoryEvents(tool, rawVal, modelFor(tool));
        const daySum = expanded.reduce((s, item) => s + (Number(item.total) || 0), 0);
        // Drop zeros only. The ONLY safe rejection for a past-day history entry is
        // a CUMULATIVE-DUMP misreport (agent sent its lifetime total as a day:
        // hVal ≈ deviceTotal). We must NOT drop legitimately large days just for
        // exceeding a median-derived cap — that silently zeroed out busy days
        // (e.g. 2026-08-10 reported 2.33B but 3×median was only 1.34B, so the
        // whole day was discarded and the personal page showed 0).
        const isCumulativeDump = completeHistoryTools.size === 0 && deviceTotal > 0 && daySum > 0.5 * deviceTotal;
        if (daySum <= 0 || isCumulativeDump) continue;
        for (const normalized of expanded) {
          const hVal = Number(normalized.total) || 0;
          const rawTokens = Number(normalized.raw_total ?? normalized.total) || 0;
          const normTokens = Number.isFinite(Number(normalized.norm))
            ? Number(normalized.norm)
            : hVal;
          if (hVal <= 0) continue;
          outEvents.push({
            tool,
            tokens: hVal,
            rawTokens,
            normTokens,
            inTokens: Number(normalized.in) || 0,
            outTokens: Number(normalized.out) || 0,
            cacheReadTokens: Number(normalized.cache_read) || 0,
            cacheWriteTokens: Number(normalized.cache_write) || 0,
            costUsd: Number(normalized.cost) || 0,
            model: normalized.model || modelFor(tool),
            pricingEstimated: Boolean(normalized.pricing_estimated),
            ...(normalized.day_signature ? { daySignature: normalized.day_signature } : {}),
          });
        }
      }
      // Write every event for the day. No DAY_CAP truncation: a real busy day can
      // legitimately exceed any statistical cap, and the cumulative-dump guard
      // above is the sole protective filter.
      for (const e of outEvents) {
        const ev: TimeseriesEvent = {
          timestamp: new Date(dateStr).getTime(),
          tool: e.tool,
          model: e.model,
          tokens: e.tokens,
          rawTokens: e.rawTokens,
          normTokens: e.normTokens,
          inTokens: e.inTokens,
          outTokens: e.outTokens,
          cacheReadTokens: e.cacheReadTokens,
          cacheWriteTokens: e.cacheWriteTokens,
          costUsd: e.costUsd,
          pricingEstimated: e.pricingEstimated,
          pricingSnapshotDate: PRICING_SNAPSHOT_DATE,
          cacheHit: e.cacheReadTokens > 0,
          deviceId,
          source: completeHistoryTools.size > 0 ? 'agent-history-v2' : 'agent-history-legacy',
          ...(e.daySignature ? { daySignature: e.daySignature } : {}),
        };
        replacementValues.push(JSON.stringify(ev));
      }
      await replaceRedisList(kv, rawKey, replacementValues, updateLease.commit);
    }
  }

  // 1.6 Heal MISSING past days from cumulative SNAPSHOT DELTAS (robust path).
  // Each device upload stores `snap:DATE = cumulative total`. The delta between
  // consecutive snapshots is the true daily usage for the later date — immune to
  // the agent's flaky per-day history. Runs every upload, so gaps self-heal as
  // snapshots accumulate across days. `today` is handled by the delta loop below,
  // so it is skipped here. We only fill days that have NO timeseries yet, never
  // overwriting good data.
  if (completeHistoryTools.size === 0 && !excludesLegacyCodex) {
    const perDevice: Record<string, { date: string; total: number }[]> = {};
    for (const sk of legacySnapshotKeys) {
      const raw = await kv.get(sk);
      if (!raw) continue;
      try {
        const o = JSON.parse(raw);
        const parts = snapshotKeyParts(sk);
        if (!parts) continue;
        (perDevice[parts.deviceId] ||= []).push({ date: parts.date, total: o.total });
      } catch { /* ignore */ }
    }
    // Derive a sane cap from the distribution of snapshot deltas so a context-
    // resend phantom (~full lifetime in one jump) is rejected, but legit big days pass.
    const allDeltas: number[] = [];
    for (const did of Object.keys(perDevice)) {
      const arr = perDevice[did].sort((a, b) => (a.date < b.date ? -1 : 1));
      for (let i = 1; i < arr.length; i++) {
        const d = arr[i].total - arr[i - 1].total;
        if (d > 0) allDeltas.push(d);
      }
    }
    allDeltas.sort((a, b) => a - b);
    const snapMedian = allDeltas.length ? allDeltas[Math.floor(allDeltas.length / 2)] : 0;
    const SNAP_DAY_CAP = snapMedian > 0 ? Math.max(10 * snapMedian, 2_000_000_000) : 2_000_000_000;

    for (const did of Object.keys(perDevice)) {
      const arr = perDevice[did].sort((a, b) => (a.date < b.date ? -1 : 1));
      for (let i = 1; i < arr.length; i++) {
        const prev = arr[i - 1];
        const cur = arr[i];
        if (cur.date >= todayStr) continue; // today handled by delta loop
        const dayKey = `user:${userId}:timeseries:${cur.date}`;
        const existing = await kv.lrange(dayKey, 0, -1);
        if (existing.length) continue; // already attributed — never overwrite good data
        const delta = cur.total - prev.total;
        if (delta <= 0 || delta > SNAP_DAY_CAP) continue;
        const ev: TimeseriesEvent = {
          timestamp: new Date(cur.date).getTime(),
          tool: 'codex',
          model: 'gpt-5.6-sol',
          tokens: delta,
          rawTokens: delta,
          inTokens: delta * 0.9,
          outTokens: delta * 0.1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          cacheHit: false,
          costUsd: Number(normalizeToolTokens('codex', {
            total: delta, raw_total: delta, in: delta * 0.9, out: delta * 0.1,
            cache_read: 0, cache_write: 0,
          }).cost) || 0,
          pricingEstimated: true,
          pricingSnapshotDate: PRICING_SNAPSHOT_DATE,
          deviceId: did,
          source: 'snapshot-delta'
        };
        pendingRpushes.push([dayKey, [JSON.stringify(ev)]]);
      }
    }
  }

  // --- TODAY from cumulative high-water deltas for history-less tools ---
  // Tracks both `high_water` (all-time max) and `last_seen` (latest observed
  // raw reading):
  //  • Normal growth above high_water counts exact delta.
  //  • Transient miss & remount back to old DB (>= 80% of high_water) produces
  //    delta = 0 (no phantom double-count).
  //  • Genuine local DB cleanup followed by new usage (last_seen < 80% high_water
  //    and rising) still records real new usage and advances device lifetime
  //    instead of creating a permanent blind spot.
  const watermarkKey = `user:${userId}:device:${deviceId}:watermarks`;
  let watermarks: Record<string, any> = {};
  try {
    const raw = await kv.get(watermarkKey);
    if (raw) watermarks = JSON.parse(raw);
  } catch { watermarks = {}; }

  let deviceDataUpdatedByResetGrowth = false;
  for (const [tool, valObj] of Object.entries(incomingTokens)) {
    if (tool === 'total' || tool === 'history') continue;
    if (excludesLegacyCodex && isLegacyCodexTool(tool)) continue;
    if (completeHistoryTools.has(tool)) continue;
    const vobj = valObj as any;
    const oldToolData = watermarks[tool] || oldDeviceTokens[tool];
    const hasBaseline = !!oldToolData;
    const oldHigh = oldToolData ? (Number(oldToolData.total) || 0) : 0;
    const lastSeen = oldToolData
      ? (Number.isFinite(Number(oldToolData.last_seen)) ? Number(oldToolData.last_seen) : oldHigh)
      : 0;
    const lastSeenCounters = oldToolData?.last_seen_counters || oldToolData;
    const valTotal = Number(vobj.total) || 0;
    const deltaAboveHigh = valTotal - oldHigh;
    const isPostResetGrowth = hasBaseline && oldHigh > 0 && lastSeen > 0
      && valTotal > lastSeen && valTotal < oldHigh * 0.8;

    // No baseline for this device: never record the full cumulative as "today"
    // (that created the 1.3B phantom). Fall back to a *sane* history[today]
    // value, else skip.
    let eventTokens = 0, rawTokens = 0, normTokens = 0;
    let inTokens = 0, outTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0;
    if (hasBaseline && deltaAboveHigh > 0) {
      eventTokens = deltaAboveHigh;
      rawTokens = Math.max(0, (Number(vobj.raw_total) || valTotal) - (Number(oldToolData.raw_total) || oldHigh));
      normTokens = Math.max(0, (Number(vobj.norm) || valTotal) - (Number(oldToolData.norm) || oldHigh));
      inTokens = Math.max(0, (Number(vobj.in) || 0) - (Number(oldToolData.in) || 0));
      outTokens = Math.max(0, (Number(vobj.out) || 0) - (Number(oldToolData.out) || 0));
      cacheReadTokens = Math.max(0, (Number(vobj.cache_read) || 0) - (Number(oldToolData.cache_read) || 0));
      cacheWriteTokens = Math.max(0, (Number(vobj.cache_write) || 0) - (Number(oldToolData.cache_write) || 0));
    } else if (isPostResetGrowth) {
      const postResetDelta = valTotal - lastSeen;
      if (postResetDelta > 0 && postResetDelta <= DAY_CAP) {
        eventTokens = postResetDelta;
        rawTokens = Math.max(0, (Number(vobj.raw_total) || valTotal) - (Number(lastSeenCounters?.raw_total) || lastSeen));
        normTokens = Math.max(0, (Number(vobj.norm) || valTotal) - (Number(lastSeenCounters?.norm) || lastSeen));
        inTokens = Math.max(0, (Number(vobj.in) || 0) - (Number(lastSeenCounters?.in) || 0));
        outTokens = Math.max(0, (Number(vobj.out) || 0) - (Number(lastSeenCounters?.out) || 0));
        cacheReadTokens = Math.max(0, (Number(vobj.cache_read) || 0) - (Number(lastSeenCounters?.cache_read) || 0));
        cacheWriteTokens = Math.max(0, (Number(vobj.cache_write) || 0) - (Number(lastSeenCounters?.cache_write) || 0));
        // Advance persisted lifetime totals for this device by the genuine post-reset delta.
        const baseStored = normalizedTokens[tool] || oldDeviceTokens[tool];
        if (baseStored) {
          normalizedTokens[tool] = normalizeToolTokens(tool, {
            ...baseStored,
            total: (Number(baseStored.total) || 0) + eventTokens,
            raw_total: (Number(baseStored.raw_total ?? baseStored.total) || 0) + (rawTokens || eventTokens),
            in: (Number(baseStored.in) || 0) + inTokens,
            out: (Number(baseStored.out) || 0) + outTokens,
            cache_read: (Number(baseStored.cache_read) || 0) + cacheReadTokens,
            cache_write: (Number(baseStored.cache_write) || 0) + cacheWriteTokens,
            cost: undefined,
            pricing_snapshot_date: undefined,
          });
          deviceDataUpdatedByResetGrowth = true;
        }
      }
    } else if (!hasBaseline && valTotal > 0) {
      const ht = historyData && (historyData[todayStr] as Record<string, any> | undefined)?.[tool];
      const hv = ht ? (typeof ht === 'object' ? (Number(ht.total) || 0) : (Number(ht) || 0)) : 0;
      if (hv > 0 && hv <= DAY_CAP) {
        eventTokens = hv;
        rawTokens = ht && typeof ht === 'object' ? (Number(ht.raw_total) || hv) : hv;
        const normalizedHistory = normalizeToolTokens(tool, ht);
        normTokens = Number(normalizedHistory.norm) || 0;
        inTokens = Number(normalizedHistory.in) || 0;
        outTokens = Number(normalizedHistory.out) || 0;
        cacheReadTokens = Number(normalizedHistory.cache_read) || 0;
        cacheWriteTokens = Number(normalizedHistory.cache_write) || 0;
      }
    }
    const nextWatermark: Record<string, any> = {};
    const effectiveStored = normalizedTokens[tool] || vobj;
    for (const counter of ['total', 'raw_total', 'norm', 'in', 'out', 'cache_read', 'cache_write']) {
      nextWatermark[counter] = Math.max(
        Number(oldToolData?.[counter]) || 0,
        Number(effectiveStored?.[counter]) || 0,
        Number(vobj[counter]) || 0,
      );
    }
    nextWatermark.last_seen = valTotal;
    nextWatermark.last_seen_counters = {
      total: valTotal,
      raw_total: Number(vobj.raw_total) || valTotal,
      norm: Number(vobj.norm) || valTotal,
      in: Number(vobj.in) || 0,
      out: Number(vobj.out) || 0,
      cache_read: Number(vobj.cache_read) || 0,
      cache_write: Number(vobj.cache_write) || 0,
    };
    watermarks[tool] = nextWatermark;

    if (eventTokens <= 0 || eventTokens > DAY_CAP) continue;

    const pricedEvent = normalizeToolTokens(tool, {
      total: rawTokens || eventTokens,
      raw_total: rawTokens || eventTokens,
      in: inTokens,
      out: outTokens,
      cache_read: cacheReadTokens,
      cache_write: cacheWriteTokens,
      model: vobj.model,
    });
    const event: TimeseriesEvent = {
      timestamp: now,
      tool,
      model: pricedEvent.model || modelFor(tool),
      tokens: eventTokens,
      rawTokens: rawTokens || eventTokens,
      normTokens: Number(pricedEvent.norm) || normTokens,
      inTokens,
      outTokens,
      cacheReadTokens,
      cacheWriteTokens,
      costUsd: Number(pricedEvent.cost) || 0,
      pricingEstimated: Boolean(pricedEvent.pricing_estimated),
      pricingSnapshotDate: PRICING_SNAPSHOT_DATE,
      cacheHit: cacheReadTokens > 0,
      deviceId,
      source: 'cumulative-delta-v2',
    };
    pendingRpushes.push([`user:${userId}:timeseries:${todayStr}`, [JSON.stringify(event)]]);
  }
  const watermarkSets: Array<[string, string]> = [[watermarkKey, JSON.stringify(watermarks)]];
  if (deviceDataUpdatedByResetGrowth) {
    normalizedTokens['total'] = Object.entries(normalizedTokens)
      .filter(([tool]) => tool !== 'total' && tool !== 'history')
      .reduce((acc, [, val]) => acc + (Number((val as any).total) || 0), 0);
    watermarkSets.push([`user:${userId}:device:${deviceId}:data`, JSON.stringify({
      userId,
      name,
      image,
      tokens: normalizedTokens,
      updatedAt: new Date().toISOString(),
    })]);
  }
  await updateLease.commit({
    sets: watermarkSets,
    rpushes: pendingRpushes,
  });
  
  // 2. Fetch all devices for this user
  const deviceKeys = await scanKeys(`user:${userId}:device:*:data`);
  
  const aggregatedTokens: Record<string, any> = {};

  const addToolTokens = (tool: string, raw: any) => {
    const value = normalizeToolTokens(tool, raw);
    if (!aggregatedTokens[tool]) {
      aggregatedTokens[tool] = {
        total: 0, raw_total: 0, norm: 0, in: 0, out: 0,
        cache_read: 0, cache_write: 0, cost: 0, turns: 0,
        model: value.model || 'unknown',
        models: {} as Record<string, { total: number; norm: number; cost: number }>,
      };
    }
    const target = aggregatedTokens[tool];
    const total = Number(value.total) || 0;
    const norm = Number.isFinite(Number(value.norm)) ? Number(value.norm) : total;
    const cost = Number(value.cost) || 0;
    target.total += total;
    target.raw_total += Number(value.raw_total ?? value.total) || 0;
    target.norm += norm;
    target.in += Number(value.in) || 0;
    target.out += Number(value.out) || 0;
    target.cache_read += Number(value.cache_read) || 0;
    target.cache_write += Number(value.cache_write) || 0;
    target.cost += cost;
    target.turns += Number(value.turns) || 0;
    if (value.model && value.model !== 'unknown') {
      if (!target.model || target.model === 'unknown') target.model = value.model;
    }
    const incomingModels = value.models && typeof value.models === 'object' && !Array.isArray(value.models)
      ? Object.entries(value.models).filter(([, m]: [string, any]) => Number(m?.total) > 0)
      : [];
    if (incomingModels.length > 0) {
      const incomingModelTotal = incomingModels.reduce((sum, [, m]: [string, any]) => sum + (Number(m?.total) || 0), 0);
      for (const [mKey, mVal] of incomingModels as Array<[string, any]>) {
        const canonicalKey = normalizeModelId(mKey || tool).id;
        if (!target.models[canonicalKey]) target.models[canonicalKey] = { total: 0, norm: 0, cost: 0 };
        const mTotal = Number(mVal.total) || 0;
        const mNorm = Number(mVal.norm ?? mVal.total) || 0;
        const mCost = Number.isFinite(Number(mVal.cost))
          ? Number(mVal.cost)
          : (Number.isFinite(Number(mVal.out)) || Number.isFinite(Number(mVal.cache_read))
            ? Number(normalizeToolTokens(canonicalKey, { ...mVal, model: canonicalKey }).cost) || 0
            : (incomingModelTotal > 0 ? cost * (mTotal / incomingModelTotal) : 0));
        target.models[canonicalKey].total += mTotal;
        target.models[canonicalKey].norm += mNorm;
        target.models[canonicalKey].cost += mCost;
      }
    } else if (total > 0) {
      const modelKey = value.model || 'unknown';
      if (!target.models[modelKey]) target.models[modelKey] = { total: 0, norm: 0, cost: 0 };
      target.models[modelKey].total += total;
      target.models[modelKey].norm += norm;
      target.models[modelKey].cost += cost;
    }
  };
  
  if (deviceKeys.length > 0) {
    const devicePrefix = `user:${userId}:device:`;
    const deviceIds = deviceKeys.map((key) => key.slice(devicePrefix.length, -':data'.length));
    const allDeviceData = await kv.mget(deviceKeys);
    // Collect normalized entries per tool so overlapping synced stores or
    // duplicate device registrations (matching dedup signature / MinHash) are
    // deduplicated instead of double-counted across devices.
    const perToolEntries: Record<string, Array<{ deviceId: string; value: any }>> = Object.create(null);
    for (let index = 0; index < allDeviceData.length; index++) {
      const dataStr = allDeviceData[index];
      if (dataStr) {
        try {
          const parsed = JSON.parse(dataStr as string);
          if (parsed && parsed.tokens) {
            const normalizedDevice = normalizeDeviceUpload(parsed.tokens, {
              hasCodexLedger: codexView.state.devices[deviceIds[index]]?.version === 5,
            });
            for (const [tool, value] of Object.entries(normalizedDevice)) {
              (perToolEntries[tool] ||= []).push({ deviceId: deviceIds[index], value });
            }
          }
        } catch (e) {}
      }
    }
    for (const [tool, entries] of Object.entries(perToolEntries)) {
      const deduped: Array<{ deviceId: string; value: any }> = [];
      for (const entry of entries) {
        const matchIndex = deduped.findIndex((existing) =>
          dedupSignaturesOverlap(existing.value?.dedup, entry.value?.dedup),
        );
        if (matchIndex >= 0) {
          if ((Number(entry.value?.total) || 0) > (Number(deduped[matchIndex].value?.total) || 0)) {
            deduped[matchIndex] = entry;
          }
        } else {
          deduped.push(entry);
        }
      }
      for (const entry of deduped) addToolTokens(tool, entry.value);
    }
  }

  if (codexSummary?.lifetime) {
    const lifetime = codexSummary.lifetime;
    addToolTokens('codex', {
      total: Number(lifetime.total) || 0,
      raw_total: Number(lifetime.total) || 0,
      norm: Number(lifetime.norm) || 0,
      in: Number(lifetime.input_total) || 0,
      out: Number(lifetime.output) || 0,
      cache_read: Number(lifetime.cache_read) || 0,
      cache_write: Number(lifetime.cache_write) || 0,
      cost: Number(lifetime.cost) || 0,
      model: 'gpt-5.6-sol',
      pricing_estimated: Boolean(lifetime.estimated),
      pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
      turns: canonicalTurnCount,
    });
    if (codexSummary.models && Object.keys(codexSummary.models).length > 0) {
      aggregatedTokens.codex.models = codexSummary.models;
    }
  }
  
  // 3. Calculate final total
  const finalTotal = Object.values(aggregatedTokens).reduce((acc, val) => acc + val.total, 0);
  aggregatedTokens['total'] = finalTotal;
  const metrics = rankMetricsFromTokens(aggregatedTokens);
  
  // 4. Save to the main user profile (preserve the original createdAt so the
  // "since when" stat is real, not hardcoded).
  let createdAt = new Date().toISOString();
  const prevDataStr = await kv.get(`user:${userId}:data`);
  if (prevDataStr) {
    try {
      const prev = JSON.parse(prevDataStr);
      if (prev.createdAt) createdAt = prev.createdAt;
    } catch (e) {}
  }
  const aggregatedData: UserRankData = {
    userId,
    name,
    image,
    tokens: aggregatedTokens,
    metrics,
    updatedAt: new Date().toISOString(),
    createdAt
  };
  
  await updateLease.commit({
    sets: [[`user:${userId}:data`, JSON.stringify(aggregatedData)]],
    zadds: [
      ['leaderboard:total', metrics.total, userId],
      ['leaderboard:norm', metrics.norm, userId],
      ['leaderboard:cost', metrics.cost, userId],
    ],
  });

  return {
    codex: codexSummary?.lifetime ? {
      total: Number(codexSummary.lifetime.total) || 0,
      norm: Number(codexSummary.lifetime.norm) || 0,
      cost: Number(codexSummary.lifetime.cost) || 0,
      turns: canonicalTurnCount,
    } : null,
    pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
  } satisfies TokenUpdateResult;

  } finally {
    await updateLease.release();
  }
}

// Project old audit-mixed profiles onto the same measured ledger used by periods.
// No original record is changed by a leaderboard read.
export async function getUserRankDataWithRedis(redis: any, userId: string): Promise<UserRankData | null> {
  const raw = await redis.get('user:' + userId + ':data');
  if (!raw) return null;
  const row = JSON.parse(raw) as UserRankData;
  const view = await readCodexRankView(redis, userId);
  if (view.summary?.lifetime && typeof view.summary.lifetime.input_total === 'number') {
    const tokens = { ...row.tokens };
    // Only project native `codex` from the v5 ledger; preserve `codex_proxy`.
    delete tokens.codex;
    const codex = { total:0, raw_total:0, norm:0, in:0, out:0, cache_read:0, cache_write:0, cost:0 };
    const add = (value: Record<string, any>) => {
      for (const key of Object.keys(codex) as Array<keyof typeof codex>) codex[key] += Number(value[key]) || 0;
    };
    const prefix = 'user:' + userId + ':device:';
    const deviceKeys: string[] = [];
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', prefix + '*:data', 'COUNT', 500);
      cursor = next;
      deviceKeys.push(...keys);
    } while (cursor !== '0');
    const legacyKeys = [...new Set(deviceKeys)].filter(key => !view.state.devices[key.slice(prefix.length, -5)]);
    if (legacyKeys.length) {
      for (const rawDevice of await redis.mget(legacyKeys)) {
        if (!rawDevice) continue;
        const device = JSON.parse(rawDevice);
        if (device.tokens?.codex) add(normalizeToolTokens('codex', device.tokens.codex));
      }
    }
    const life = view.summary.lifetime;
    add({ total:life.total, raw_total:life.total, norm:life.norm, in:life.input_total,
      out:life.output, cache_read:life.cache_read, cache_write:life.cache_write, cost:life.cost });
    tokens.codex = { ...codex, models: view.summary.models, pricing_snapshot_date: PRICING_SNAPSHOT_DATE, pricing_estimated: Boolean(life.estimated) };
    tokens.total = Object.entries(tokens).reduce((sum,[tool,value]) => tool === 'total' || tool === 'history'
      ? sum : sum + (typeof value === 'number' ? value : Number(value?.total) || 0), 0);
    row.tokens = tokens;
  }
  for (const [tool, value] of Object.entries(row.tokens || {})) {
    if (tool === 'total' || tool === 'history' || !value || typeof value !== 'object') continue;
    // Preserve recorded costs and components. Only standardize the inclusive
    // input field, which older agents also used for non-cached input.
    value.in = Math.max(0, (Number(value.raw_total ?? value.total) || 0) - (Number(value.out) || 0));
  }
  row.metrics = rankMetricsFromTokens(row.tokens);
  return row;
}

export async function getUserRankData(userId: string) {
  const sb = getSupabaseClient();
  if (sb) return sbGetUserRankData(sb, userId);
  if (!kv) return null;
  const direct = await getUserRankDataWithRedis(kv, userId);
  if (direct) return direct;
  const normQuery = String(userId || '').trim().toLowerCase();
  if (!normQuery) return null;
  const rows = await getLeaderboardWithRedis(kv, 200, 'all', 'total');
  const matched = rows.find((r) => String(r.name || '').trim().toLowerCase() === normQuery);
  return matched ? getUserRankDataWithRedis(kv, String(matched.userId)) : null;
}

async function readVisibleTimeseries(redis: any, userId: string, dates: string[], existingView?: CodexRankView) {
  const view = existingView ?? await readCodexRankView(redis, userId);
  return Promise.all(dates.map((date) => readCodexLedgerTimeseries(redis, userId, date, view)));
}

export async function getLeaderboard(limit = 100, time = 'all', metric: RankMetric = 'total'): Promise<UserRankData[]> {
  const sb = getSupabaseClient();
  if (sb) return sbGetLeaderboard(sb, limit, time, metric);
  return kv ? getLeaderboardWithRedis(kv, limit, time, metric) : [];
}

export async function getLeaderboardWithRedis(kv: any, limit = 100, time = 'all', metric: RankMetric = 'total'): Promise<UserRankData[]> {
  if (!kv) return [];
  const date = new Date();
  const rows = await cachedRankRows(kv, time, date, () => loadLeaderboardWithRedis(kv, time, date));
  return sortRankRows(rows, metric).slice(0, limit);
}

async function loadLeaderboardWithRedis(kv: any, time: string, date: Date): Promise<UserRankData[]> {

  // Old ZSET scores may have been replaced by account snapshots. Correct every
  // candidate before sorting; truncating first would preserve an incorrect rank.
  if (time === 'all') {
    const userIds: string[] = await kv.zrevrange('leaderboard:total', 0, -1);
    const list: UserRankData[] = [];
    for (let offset = 0; offset < userIds.length; offset += 4) {
      const rows = await Promise.all(userIds.slice(offset, offset + 4).map(id => getUserRankDataWithRedis(kv, id)));
      for (const row of rows) if (row) list.push(row);
    }
    return list;
  }

  // Period views must rank by REAL activity inside the window — not by lifetime
  // Top-N. A user who is #1 this week but low lifetime would otherwise never
  // appear. So we discover every user who has timeseries data in the window,
  // aggregate their period totals, then sort.
  let days = 1;
  if (time === 'today') days = 1;
  else if (time === 'yesterday') days = 2;
  else if (time === '3d') days = 3;
  else if (time === '7d') days = 7;
  else if (time === '30d') days = 30;
  else if (time === '90d') days = 90;

  const datesToFetch: string[] = [];
  for (let i = 0; i < days; i++) {
    datesToFetch.push(beijingDateNDaysAgo(i, date));
  }

  let targetDates = datesToFetch;
  if (time === 'yesterday') {
    targetDates = [datesToFetch[1]];
  }
  const window = new Set(targetDates);

  const rankViews = new Map<string, CodexRankView>();
  const activeUserIds = await discoverActiveUserIds(window, kv, rankViews);
  if (activeUserIds.length === 0) return [];

  const baseDataResults = await kv.mget(activeUserIds.map(id => `user:${id}:data`));
  const userMap: Record<string, UserRankData> = {};
  activeUserIds.forEach((id, idx) => {
    if (baseDataResults[idx]) {
      try { userMap[id] = JSON.parse(baseDataResults[idx] as string); } catch (e) {}
    }
  });

  const tsResults: string[][][] = [];
  for (let offset = 0; offset < activeUserIds.length; offset += 4) {
    tsResults.push(...await Promise.all(activeUserIds.slice(offset, offset + 4).map(id => readVisibleTimeseries(kv, id, targetDates, rankViews.get(id)))));
  }

  const aggregatedList: UserRankData[] = [];
  for (let userIndex = 0; userIndex < activeUserIds.length; userIndex++) {
    const id = activeUserIds[userIndex];
    const baseData = userMap[id];
    if (!baseData) continue;

    const userEvents: TimeseriesEvent[] = [];
    for (const events of tsResults[userIndex]) {
      for (const evStr of events) {
        try {
          const ev = JSON.parse(evStr);
          userEvents.push(ev);
        } catch (e) {}
      }
    }

    const aggregate = aggregateRankEvents(userEvents);
    if (aggregate.metrics.total > 0) {
      aggregatedList.push({ ...baseData, tokens: aggregate.tokens, metrics: aggregate.metrics, activeDays: aggregate.activeDays });
    }
  }

  // Keyed by userId (never by display name) — two people sharing a name stay
  // separate, and a single user's multi-device data is already merged upstream
  // in updateTokenUsage.
  return aggregatedList;
}

// Scan timeseries keys and return the set of userIds that have data on any date
// inside `window`. Uses SCAN (non-blocking). Key format: user:{userId}:timeseries:{date}.
async function discoverActiveUserIds(window: Set<string>, kv: any, rankViews: Map<string, CodexRankView>): Promise<string[]> {
  if (!kv) return [];
  const ids = new Set<string>();
  let cursor = '0';
  do {
    const [next, keys] = await kv.scan(cursor, 'MATCH', 'user:*:timeseries:*', 'COUNT', 500);
    cursor = next;
    for (const key of keys) {
      const match = /^user:(.+):timeseries:(\d{4}-\d{2}-\d{2})$/.exec(key);
      if (match && window.has(match[2])) ids.add(match[1]);
    }
  } while (cursor !== '0');

  cursor = '0';
  do {
    const [next, keys] = await kv.scan(cursor, 'MATCH', 'user:*:codex:active-generation', 'COUNT', 500);
    cursor = next;
    for (const key of keys) {
      const match = /^user:(.+):codex:active-generation$/.exec(key);
      if (!match) continue;
      const view = await readCodexRankView(kv, match[1]);
      rankViews.set(match[1], view);
      if (view.state.dates.some((date) => window.has(date))) ids.add(match[1]);
    }
  } while (cursor !== '0');
  return [...ids];
}

export async function getGlobalStats(leaderboardData: UserRankData[] | null = null, metric: RankMetric = 'total') {
  if (!isStorageConfigured()) return { totalUsers: 0, totalTokens: 0 };
  
  if (leaderboardData) {
    const totalUsers = leaderboardData.length;
    const totalTokens = leaderboardData.reduce((acc, user) => acc + (user.metrics?.[metric] || 0), 0);
    return { totalUsers, totalTokens };
  }
  
  const rows = await getLeaderboard(Number.MAX_SAFE_INTEGER, 'all', metric);
  return { totalUsers: rows.length, totalTokens: rows.reduce((sum,row) => sum + row.metrics[metric], 0) };
}

export async function getUserAnalytics(userId: string, days: number = 30) {
  const sb = getSupabaseClient();
  if (sb) return sbGetUserAnalytics(sb, userId, days);
  if (!kv) return [];
  
  const dates = [];
  for (let i = 0; i < days; i++) {
    dates.push(beijingDateNDaysAgo(i));
  }
  
  const allEvents: TimeseriesEvent[] = [];
  const results = await readVisibleTimeseries(kv, userId, dates);
  for (const result of results) {
    result.forEach(item => {
          try {
            const event = JSON.parse(item);
            if (event.tool === 'codex' || event.tool === 'codex_proxy') {
              const originalTokens = Number(event.tokens) || 0;
              const hadRawTokens = event.rawTokens !== undefined;
              const total = Number(event.rawTokens ?? originalTokens) || 0;
              event.rawTokens = total;
              event.normTokens = Number.isFinite(Number(event.normTokens))
                ? Number(event.normTokens)
                : (hadRawTokens
                  ? originalTokens
                  : Math.max(0, total - (Number(event.cacheReadTokens) || 0) - (Number(event.cacheWriteTokens) || 0)));
              event.tokens = total;
            }
            allEvents.push(event);
          } catch(e) {}
    });
  }
  
  // If no events found, maybe they have total tokens but no timeseries? 
  // We can return empty array and frontend handles it.
  
  return allEvents;
}
