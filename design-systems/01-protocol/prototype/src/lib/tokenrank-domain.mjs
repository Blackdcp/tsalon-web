import { normalizeModelId, priceUsage, PRICING_SNAPSHOT_DATE } from './token-pricing.mjs';

const COUNTERS = Object.freeze(['input_total', 'net_new_input', 'output', 'cache_read', 'cache_write', 'total', 'norm']);
const TIER_COUNTERS = Object.freeze(['net_new_input', 'cache_read', 'cache_write', 'output']);
export const MAX_RECORDS = 200_000;
const MAX_TOKENS_PER_TURN = 1e12;
const MAX_MODEL_LENGTH = 128;
const MAX_DAILY_DAYS = 3_660;
const HEX_64 = /^[a-f0-9]{64}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numberValue(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function emptyCounters() {
  return Object.fromEntries(COUNTERS.map((key) => [key, 0]));
}

function emptyMap() {
  return Object.create(null);
}

function numericFallback(raw) {
  const total = Number(raw) || 0;
  return {
    total,
    raw_total: total,
    norm: total,
    in: total * 0.9,
    out: total * 0.1,
    cache_read: 0,
    cache_write: 0,
  };
}

function sanitizeDedupMetadata(raw) {
  if (!isObject(raw)) return null;
  const signature = typeof raw.signature === 'string' && /^[a-f0-9]{16,64}$/i.test(raw.signature)
    ? raw.signature.toLowerCase()
    : '';
  const minhash = Array.isArray(raw.minhash)
    ? [...new Set(raw.minhash.filter((item) => typeof item === 'string' && /^[a-f0-9]{8,24}$/i.test(item))
      .map((item) => item.toLowerCase()))].sort().slice(0, 128)
    : [];
  if (!signature && !minhash.length) return null;
  return { ...(signature ? { signature } : {}), ...(minhash.length ? { minhash } : {}) };
}

export function dedupSignaturesOverlap(left, right) {
  const a = sanitizeDedupMetadata(left);
  const b = sanitizeDedupMetadata(right);
  if (!a || !b) return false;
  if (a.signature && b.signature && a.signature === b.signature) return true;
  if (a.minhash?.length >= 8 && b.minhash?.length >= 8) {
    const setB = new Set(b.minhash);
    let intersection = 0;
    for (const item of a.minhash) if (setB.has(item)) intersection += 1;
    const union = a.minhash.length + b.minhash.length - intersection;
    if (union > 0 && intersection / union >= 0.85) return true;
  }
  return false;
}

export function normalizeToolTokens(tool, raw) {
  const value = typeof raw === 'number' ? numericFallback(raw) : { ...(raw || {}) };
  const suppliedCentralCost = value.pricing_snapshot_date === PRICING_SNAPSHOT_DATE
    && Number.isFinite(Number(value.cost)) ? Number(value.cost) : null;
  const total = Number(value.raw_total ?? value.total) || 0;
  const cacheRead = Number(value.cache_read) || 0;
  const cacheWrite = Number(value.cache_write) || 0;
  const hasIn = Number.isFinite(Number(value.in));
  const hasOut = Number.isFinite(Number(value.out));
  const out = hasOut ? Number(value.out) : hasIn ? Math.max(0, total - Number(value.in)) : total * 0.1;
  // Some legacy clients supplied net input under `in`, and older synthetic
  // splits rounded each side separately. Total and output define inclusive
  // input unambiguously; cache is a subset of that input.
  const input = Math.max(0, total - out);
  const netNewInput = Math.max(0, input - cacheRead - cacheWrite);
  const model = normalizeModelId(value.model || tool);
  const price = priceUsage(value.model || tool, {
    base: { net_new_input: netNewInput, cache_read: cacheRead, cache_write: cacheWrite, output: out },
    long: { net_new_input: 0, cache_read: 0, cache_write: 0, output: 0 },
  });
  value.total = total;
  value.raw_total = total;
  value.norm = Math.max(0, total - cacheRead - cacheWrite);
  value.in = input;
  value.out = out;
  value.cache_read = cacheRead;
  value.cache_write = cacheWrite;
  value.cost = suppliedCentralCost ?? price.usd;
  value.model = model.id;
  value.pricing_estimated = suppliedCentralCost === null ? price.estimated : Boolean(value.pricing_estimated);
  value.pricing_snapshot_date = PRICING_SNAPSHOT_DATE;
  if (Object.hasOwn(value, 'dedup')) {
    const sanitized = sanitizeDedupMetadata(value.dedup);
    if (sanitized) value.dedup = sanitized;
    else delete value.dedup;
  }
  if (Object.hasOwn(value, 'day_signature')) {
    if (typeof value.day_signature === 'string' && /^[a-f0-9]{16,64}$/i.test(value.day_signature)) {
      value.day_signature = value.day_signature.toLowerCase();
    } else {
      delete value.day_signature;
    }
  }
  return value;
}

export function normalizeDeviceUpload(tokens = {}, { hasCodexLedger = false } = {}) {
  const normalized = {};
  for (const [tool, raw] of Object.entries(tokens || {})) {
    if (tool === 'total' || tool === 'history') continue;
    // Codex v5 ledger covers native ~/.codex sessions (`codex`) only; never
    // drop `codex_proxy` (OpenCodex / CodexManager proxy traffic).
    if (hasCodexLedger && tool === 'codex') continue;
    if (typeof raw !== 'number' && (!raw || typeof raw !== 'object' || Array.isArray(raw))) continue;
    normalized[tool] = normalizeToolTokens(tool, raw);
  }
  return normalized;
}

function compareStrings(left, right) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function emptyAggregate() {
  return { ...emptyCounters(), cost: 0, estimated: false };
}

function addCounters(target, source) {
  for (const key of COUNTERS) target[key] += source[key];
}

function isCalendarDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function validCounters(raw) {
  if (!isObject(raw)) return false;
  if (COUNTERS.some((key) => numberValue(raw[key]) === null)) return false;
  if (raw.total > MAX_TOKENS_PER_TURN) return false;
  return raw.input_total === raw.net_new_input + raw.cache_read + raw.cache_write
    && raw.total === raw.input_total + raw.output
    && raw.norm === raw.net_new_input + raw.output;
}

function validTiers(raw, record) {
  if (!isObject(raw) || !isObject(raw.base) || !isObject(raw.long)) return false;
  for (const key of TIER_COUNTERS) {
    if (numberValue(raw.base[key]) === null || numberValue(raw.long[key]) === null) return false;
    if (raw.base[key] + raw.long[key] !== record[key]) return false;
  }
  return true;
}

function sanitizedCounters(raw) {
  return Object.fromEntries(COUNTERS.map((key) => [key, raw[key]]));
}

function sanitizedTiers(raw) {
  return {
    base: Object.fromEntries(TIER_COUNTERS.map((key) => [key, raw.base[key]])),
    long: Object.fromEntries(TIER_COUNTERS.map((key) => [key, raw.long[key]])),
  };
}

function validDaily(raw, record) {
  if (!isObject(raw) || Object.keys(raw).length > MAX_DAILY_DAYS) return false;
  const total = emptyCounters();
  for (const [day, usage] of Object.entries(raw)) {
    if (!isCalendarDate(day) || !validCounters(usage)) return false;
    if (Object.hasOwn(usage, 'pricing_tiers') && !validTiers(usage.pricing_tiers, usage)) return false;
    addCounters(total, usage);
  }
  return COUNTERS.every((key) => total[key] === record[key]);
}

function dailyPricingTiers(record, usage) {
  if (validTiers(usage?.pricing_tiers, usage)) return usage.pricing_tiers;
  const tiers = {
    base: Object.fromEntries(TIER_COUNTERS.map((key) => [key, 0])),
    long: Object.fromEntries(TIER_COUNTERS.map((key) => [key, 0])),
  };
  for (const key of TIER_COUNTERS) {
    const recordAmount = Number(record[key]) || 0;
    const dailyAmount = Number(usage?.[key]) || 0;
    const baseRatio = recordAmount > 0 ? (Number(record.pricing_tiers?.base?.[key]) || 0) / recordAmount : 0;
    tiers.base[key] = dailyAmount * baseRatio;
    tiers.long[key] = dailyAmount - tiers.base[key];
  }
  return tiers;
}

export function validateTurnRecord(raw) {
  if (!isObject(raw) || !HEX_64.test(raw.turn_key) || !HEX_64.test(raw.session_key)) return null;
  if (typeof raw.model !== 'string' || !raw.model.trim() || raw.model.length > MAX_MODEL_LENGTH || !validCounters(raw)) return null;
  if (!validTiers(raw.pricing_tiers, raw) || !validDaily(raw.daily, raw)) return null;
  const counters = sanitizedCounters(raw);
  const pricing_tiers = sanitizedTiers(raw.pricing_tiers);
  const daily = emptyMap();
  const recordForTierMigration = { ...counters, pricing_tiers };
  for (const [day, usage] of Object.entries(raw.daily)) {
    daily[day] = {
      ...sanitizedCounters(usage),
      pricing_tiers: sanitizedTiers(dailyPricingTiers(recordForTierMigration, usage)),
    };
  }
  return {
    turn_key: raw.turn_key.toLowerCase(),
    session_key: raw.session_key.toLowerCase(),
    model: normalizeModelId(raw.model).id,
    ...counters,
    pricing_tiers,
    daily,
    ...(raw.source_kind === 'sqlite_fallback' ? { source_kind: 'sqlite_fallback' } : {}),
  };
}

function completeness(record) {
  return (record.model !== 'unknown' ? 1 : 0) + Object.keys(record.daily).length + TIER_COUNTERS.length;
}

function compareRecords(left, right, leftDevice = '', rightDevice = '') {
  // Real JSONL per-turn records always beat sqlite_fallback summaries.
  const fallback = (left.source_kind === 'sqlite_fallback' ? 1 : 0)
    - (right.source_kind === 'sqlite_fallback' ? 1 : 0);
  if (fallback) return fallback;
  // Rank higher measured usage ahead of metadata completeness so a tiny
  // partial record with a known model cannot overwrite a complete turn.
  const total = right.total - left.total;
  if (total) return total;
  const complete = completeness(right) - completeness(left);
  if (complete) return complete;
  return compareStrings(leftDevice, rightDevice);
}

function canonicalVersions(envelope) {
  const versions = emptyMap();
  if (!isObject(envelope) || !isObject(envelope.device_versions)) return versions;
  for (const [deviceId, record] of Object.entries(envelope.device_versions)) {
    const validRecord = validateTurnRecord(record);
    if (deviceId && validRecord) versions[deviceId] = validRecord;
  }
  return versions;
}

function materializeEnvelope(versions) {
  const sourceDevices = Object.keys(versions).sort(compareStrings);
  for (const deviceId of sourceDevices) versions[deviceId].daily = Object.fromEntries(Object.entries(versions[deviceId].daily));
  const winner = sourceDevices
    .map((deviceId) => ({ deviceId, record: versions[deviceId] }))
    .sort((left, right) => compareRecords(left.record, right.record, left.deviceId, right.deviceId))[0];
  return {
    // These versions are already owned, validated copies. The canonical winner
    // is a read-only view of one version, not another full copy of its history.
    record: winner.record,
    device_versions: Object.assign(emptyMap(), Object.fromEntries(sourceDevices.map(id => [id, versions[id]]))),
    source_devices: sourceDevices,
  };
}

export function restoreCanonicalEnvelope(envelope) {
  if (!isObject(envelope?.device_versions)) return null;
  const versions = canonicalVersions(envelope);
  if (!Object.keys(versions).length || Object.keys(versions).length !== Object.keys(envelope.device_versions).length) return null;
  const restored = materializeEnvelope(versions);
  // Match JSON-decoded v1 maps; fromEntries also safely preserves __proto__ IDs.
  restored.device_versions = Object.fromEntries(Object.entries(restored.device_versions));
  return restored;
}

function sortedCanonical(turns) {
  return Object.assign(emptyMap(), Object.fromEntries(Object.keys(turns).sort(compareStrings).map((key) => [key, turns[key]])));
}

export function reconcileDeviceTurns(existing = {}, deviceId, incoming = [], options = {}) {
  if (!isObject(existing) || typeof deviceId !== 'string' || !deviceId || !Array.isArray(incoming) || incoming.length > MAX_RECORDS) {
    return sortedCanonical(Object.fromEntries(Object.entries(existing || {}).filter(([, envelope]) => isObject(envelope))));
  }
  const records = incoming.map(validateTurnRecord);
  if (records.some((record) => record === null)) return sortedCanonical(structuredClone(existing));

  const pruneMissing = Boolean(options?.pruneMissing);
  const next = emptyMap();
  for (const [key, envelope] of Object.entries(existing)) {
    // History-preserving merge is the default: pruning/archiving local JSONL
    // files on a device must never erase historical turns from the ledger.
    // Explicit maintenance callers may pass `{ pruneMissing: true }`.
    const rawVersions = envelope?.device_versions || {};
    const keptVersions = pruneMissing
      ? Object.fromEntries(Object.entries(rawVersions).filter(([id]) => id !== deviceId))
      : rawVersions;
    const versions = canonicalVersions({ device_versions: keptVersions });
    if (Object.keys(versions).length) next[key] = materializeEnvelope(versions);
  }
  for (const record of records) {
    const versions = next[record.turn_key]?.device_versions || emptyMap();
    versions[deviceId] = record;
    next[record.turn_key] = materializeEnvelope(versions);
  }
  // Session-level deduplication: whenever real per-turn JSONL records exist
  // for a session (from any device or earlier upload), suppress sqlite_fallback
  // summaries for that same session so it is never counted twice.
  const realSessionKeys = new Set();
  for (const envelope of Object.values(next)) {
    if (envelope?.record?.source_kind !== 'sqlite_fallback') {
      realSessionKeys.add(envelope.record.session_key);
    }
  }
  if (realSessionKeys.size > 0) {
    for (const [key, envelope] of Object.entries(next)) {
      if (envelope?.record?.source_kind === 'sqlite_fallback' && realSessionKeys.has(envelope.record.session_key)) {
        delete next[key];
      }
    }
  }
  return sortedCanonical(next);
}

function addUsage(target, usage, cost = 0, estimated = false) {
  addCounters(target, usage);
  target.cost += cost;
  target.estimated ||= estimated;
}

export function aggregateCanonicalTurns(turns = {}) {
  const daily = emptyMap();
  const models = emptyMap();
  for (const envelope of Object.values(turns || {})) {
    const record = validateTurnRecord(envelope?.record);
    if (!record) continue;
    const price = priceUsage(record.model, record.pricing_tiers);
    const normalized = normalizeModelId(record.model);
    if (!models[normalized.id]) models[normalized.id] = emptyAggregate();
    addUsage(models[normalized.id], record, price.usd, price.estimated);
    for (const [day, usage] of Object.entries(record.daily)) {
      if (!daily[day]) daily[day] = emptyAggregate();
      const dayPrice = priceUsage(record.model, dailyPricingTiers(record, usage));
      addUsage(daily[day], usage, dayPrice.usd, dayPrice.estimated);
    }
  }
  const lifetime = emptyAggregate();
  for (const usage of Object.values(daily)) addUsage(lifetime, usage, usage.cost, usage.estimated);
  return {
    lifetime,
    daily: Object.assign(emptyMap(), Object.fromEntries(Object.keys(daily).sort(compareStrings).map((day) => [day, daily[day]]))),
    models: Object.assign(emptyMap(), Object.fromEntries(Object.keys(models).sort(compareStrings).map((model) => [model, models[model]]))),
  };
}

export function metricValue(aggregate, metric) {
  const value = aggregate?.lifetime?.[metric];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function expandDailyHistoryEvents(tool, rawVal, fallbackModel = 'unknown') {
  const normalizedDay = normalizeToolTokens(tool, rawVal);
  const dayTotal = Number(normalizedDay.total) || 0;
  if (dayTotal <= 0) return [];
  const daySig = normalizedDay.day_signature || null;

  const rawModels = rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)
    && rawVal.models && typeof rawVal.models === 'object' && !Array.isArray(rawVal.models)
    ? Object.entries(rawVal.models)
    : [];

  if (rawModels.length > 0) {
    const grouped = new Map();
    for (const [mKey, mVal] of rawModels) {
      if (!mVal || typeof mVal !== 'object') continue;
      const mTotal = Number(mVal.raw_total ?? mVal.total) || 0;
      if (mTotal <= 0) continue;
      const canonicalModel = normalizeModelId(mKey || tool).id;
      const cur = grouped.get(canonicalModel) || {
        total: 0,
        raw_total: 0,
        in: 0,
        out: 0,
        cache_read: 0,
        cache_write: 0,
      };
      const mOut = Number.isFinite(Number(mVal.out)) ? Number(mVal.out) : Math.max(0, mTotal - (Number(mVal.in) || 0));
      const mIn = Math.max(0, mTotal - mOut);
      cur.total += mTotal;
      cur.raw_total += mTotal;
      cur.in += mIn;
      cur.out += mOut;
      cur.cache_read += Number(mVal.cache_read) || 0;
      cur.cache_write += Number(mVal.cache_write) || 0;
      grouped.set(canonicalModel, cur);
    }

    if (grouped.size > 0) {
      const results = [];
      let emittedTotal = 0;
      let emittedOut = 0;
      let emittedCacheRead = 0;
      let emittedCacheWrite = 0;
      for (const [canonicalModel, stats] of grouped.entries()) {
        const entry = normalizeToolTokens(tool, {
          ...stats,
          model: canonicalModel,
          ...(daySig ? { day_signature: daySig } : {}),
        });
        results.push(entry);
        emittedTotal += Number(entry.total) || 0;
        emittedOut += Number(entry.out) || 0;
        emittedCacheRead += Number(entry.cache_read) || 0;
        emittedCacheWrite += Number(entry.cache_write) || 0;
      }
      const remainderTotal = dayTotal - emittedTotal;
      if (remainderTotal > 1) {
        const remOut = Math.max(0, (Number(normalizedDay.out) || 0) - emittedOut);
        const remIn = Math.max(0, remainderTotal - remOut);
        const remCacheRead = Math.max(0, (Number(normalizedDay.cache_read) || 0) - emittedCacheRead);
        const remCacheWrite = Math.max(0, (Number(normalizedDay.cache_write) || 0) - emittedCacheWrite);
        const remModel = !grouped.has(normalizedDay.model || fallbackModel)
          ? (normalizedDay.model || fallbackModel)
          : 'unknown';
        results.push(normalizeToolTokens(tool, {
          total: remainderTotal,
          raw_total: remainderTotal,
          in: remIn,
          out: remOut,
          cache_read: remCacheRead,
          cache_write: remCacheWrite,
          model: remModel,
          ...(daySig ? { day_signature: daySig } : {}),
        }));
      }
      return results;
    }
  }

  return [{
    ...normalizedDay,
    model: normalizedDay.model || fallbackModel,
  }];
}

export function aggregateRankEvents(events = []) {
  const metrics = { total: 0, norm: 0, cost: 0 };
  const tokens = {};
  // Deduplicate synced-folder / duplicate-device daily events that carry the
  // exact same content signature for the same (tool, canonical model, day).
  const seenSignatures = new Set();
  const activeDaySet = new Set();
  for (const event of events || []) {
    const tool = String(event?.tool || 'unknown');
    const modelKey = normalizeModelId(event?.model || tool).id;
    const dayBucket = Number.isFinite(Number(event?.timestamp))
      ? new Date(Number(event.timestamp) + 8 * 3600 * 1000).toISOString().slice(0, 10)
      : '';
    const daySig = typeof event?.daySignature === 'string' && /^[a-f0-9]{16,64}$/i.test(event.daySignature)
      ? event.daySignature.toLowerCase()
      : '';
    if (daySig) {
      const dedupKey = `${tool}|${modelKey}|${dayBucket}|${daySig}`;
      if (seenSignatures.has(dedupKey)) continue;
      seenSignatures.add(dedupKey);
    }
    const total = rankEventMetric(event, 'total');
    const norm = rankEventMetric(event, 'norm');
    const cost = rankEventMetric(event, 'cost');
    if (total > 0 && dayBucket) activeDaySet.add(dayBucket);
    if (!tokens[tool]) {
      tokens[tool] = {
        total: 0,
        raw_total: 0,
        norm: 0,
        cost: 0,
        in: 0,
        out: 0,
        cache_read: 0,
        cache_write: 0,
        models: {},
      };
    }
    const toolTokens = tokens[tool];
    toolTokens.total += total;
    toolTokens.raw_total += total;
    toolTokens.norm += norm;
    toolTokens.cost += cost;
    // Tool profiles use inclusive input; ledger events historically used net
    // input while other sources used inclusive input. Derive one stable basis.
    toolTokens.in += Math.max(0, total - (Number(event?.outTokens) || 0));
    toolTokens.out += Number(event?.outTokens) || 0;
    toolTokens.cache_read += Number(event?.cacheReadTokens) || 0;
    toolTokens.cache_write += Number(event?.cacheWriteTokens) || 0;
    if (total > 0) {
      if (!toolTokens.models[modelKey]) {
        toolTokens.models[modelKey] = { total: 0, norm: 0, cost: 0, out: 0, cache_read: 0 };
      }
      const modelTarget = toolTokens.models[modelKey];
      modelTarget.total += total;
      modelTarget.norm += norm;
      modelTarget.cost += cost;
      modelTarget.out += Number(event?.outTokens) || 0;
      modelTarget.cache_read += Number(event?.cacheReadTokens) || 0;
    }
    metrics.total += total;
    metrics.norm += norm;
    metrics.cost += cost;
  }
  tokens.total = metrics.total;
  return { metrics, tokens, activeDays: activeDaySet.size };
}

export function rankMetricsFromTokens(tokens = {}) {
  const metrics = { total: Number(tokens?.total) || 0, norm: 0, cost: 0 };
  for (const [tool, value] of Object.entries(tokens || {})) {
    if (tool === 'total' || tool === 'history') continue;
    if (typeof value === 'number') {
      metrics.norm += Number(value) || 0;
      continue;
    }
    metrics.norm += Number(value?.norm ?? value?.total) || 0;
    metrics.cost += Number(value?.cost) || 0;
  }
  return metrics;
}

export function secondaryRankMetric(metric = 'total') {
  return metric === 'total' ? 'cost' : 'total';
}

export function rankEventMetric(event, metric = 'total') {
  const total = Number(event?.rawTokens ?? event?.tokens) || 0;
  if (metric === 'total') return total;
  if (metric === 'norm' && Number.isFinite(Number(event?.normTokens))) return Number(event.normTokens);
  if (metric === 'cost' && Number.isFinite(Number(event?.costUsd))) return Number(event.costUsd);
  const normalized = normalizeToolTokens(String(event?.tool || 'unknown'), {
    total,
    raw_total: total,
    in: event?.inTokens,
    out: event?.outTokens,
    cache_read: event?.cacheReadTokens,
    cache_write: event?.cacheWriteTokens,
    model: event?.model,
  });
  return metric === 'cost' ? Number(normalized.cost) || 0 : Number(normalized.norm) || 0;
}

export function summarizeRankWindow(events = [], metric = 'total') {
  const aggregate = aggregateRankEvents(events);
  let cacheRead = 0;
  for (const [tool, value] of Object.entries(aggregate.tokens || {})) {
    if (tool === 'total' || tool === 'history' || !value || typeof value !== 'object') continue;
    cacheRead += Number(value.cache_read) || 0;
  }
  return {
    metrics: aggregate.metrics,
    selected: Number(aggregate.metrics[metric]) || 0,
    cacheRead,
    cacheRate: aggregate.metrics.total > 0 ? cacheRead / aggregate.metrics.total : 0,
    hasEvents: Array.isArray(events) && events.length > 0,
  };
}

export function personalRankPresentation(time = 'today', events = [], profileTokens = {}) {
  const presentation = { toolsUsed: 0, inTokens: 0, outTokens: 0, cacheRead: 0, cacheWrite: 0 };
  if (time === 'all') {
    const tools = Object.entries(profileTokens || {}).filter(([tool, raw]) => tool !== 'total' && tool !== 'history'
      && (typeof raw === 'number' ? raw : Number(raw?.raw_total ?? raw?.total)) > 0);
    presentation.toolsUsed = tools.length;
    for (const [, raw] of tools) {
      if (!raw || typeof raw !== 'object') continue;
      presentation.inTokens += Math.max(0, (Number(raw.in) || 0) - (Number(raw.cache_read) || 0) - (Number(raw.cache_write) || 0));
      presentation.outTokens += Number(raw.out) || 0;
      presentation.cacheRead += Number(raw.cache_read) || 0;
      presentation.cacheWrite += Number(raw.cache_write) || 0;
    }
    return presentation;
  }

  presentation.toolsUsed = new Set((events || []).filter(event => rankEventMetric(event, 'total') > 0)
    .map((event) => String(event?.tool || '')).filter(Boolean)).size;
  for (const event of events || []) {
    presentation.inTokens += Math.max(0, rankEventMetric(event, 'norm') - (Number(event?.outTokens) || 0));
    presentation.outTokens += Number(event?.outTokens) || 0;
    presentation.cacheRead += Number(event?.cacheReadTokens) || 0;
    presentation.cacheWrite += Number(event?.cacheWriteTokens) || 0;
  }
  return presentation;
}

export function rankBreakdowns(time, events = [], profileTokens = {}, metric = 'total') {
  /** @type {Record<string, number>} */
  const tools = {};
  /** @type {Record<string, number>} */
  const models = {};
  const add = (target, key, amount) => { if (amount > 0) target[key] = (target[key] || 0) + amount; };
  if (time === 'all') {
    for (const [tool, raw] of Object.entries(profileTokens)) {
      if (tool === 'total' || tool === 'history') continue;
      const value = typeof raw === 'number' ? (metric === 'cost' ? 0 : raw) : Number(raw?.[metric]) || 0;
      add(tools, tool, value);
      let attributed = 0;
      for (const [model, usage] of Object.entries(raw?.models || {})) {
        const amount = Number(usage?.[metric]) || 0;
        add(models, model, amount);
        attributed += amount;
      }
      add(models, raw?.model || normalizeModelId(tool).id, Math.max(0, value - attributed));
    }
  } else {
    for (const event of events) {
      const value = rankEventMetric(event, metric);
      add(tools, event.tool || 'unknown', value);
      add(models, event.model || normalizeModelId(event.tool).id, value);
    }
  }
  return { tools, models };
}

const RANK_TIMES = new Set(['today', 'yesterday', '3d', '7d', '30d', '90d', 'all']);
const RANK_METRICS = new Set(['total', 'norm', 'cost']);

export function resolveRankQuery(searchParams) {
  const requestedTime = searchParams?.get?.('time');
  const requestedMetric = searchParams?.get?.('metric');
  return {
    time: RANK_TIMES.has(requestedTime) ? requestedTime : '7d',
    metric: RANK_METRICS.has(requestedMetric)
      ? requestedMetric
      : searchParams?.get?.('mode') === 'cost' ? 'cost' : 'total',
  };
}

const TOOL_DISPLAY_LABELS = Object.freeze({
  codex: 'Codex',
  codex_proxy: 'Codex Proxy',
  antigravity: 'Antigravity',
  claude: 'Claude Code',
  cursor: 'Cursor',
  cherry: 'Cherry Studio',
  workbuddy: 'WorkBuddy',
  gemini: 'Gemini CLI',
  windsurf: 'Windsurf',
  copilot: 'GitHub Copilot',
  aider: 'Aider',
  opencode: 'OpenCode',
});

export function toolDisplayName(tool) {
  const key = String(tool || '').toLowerCase();
  return TOOL_DISPLAY_LABELS[key] || (key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Unknown');
}

export function computeUserBadges(user = {}, options = {}) {
  const rank = Number(options?.rank) || 0;
  const streak = Number(options?.streak) || 0;
  const activeDays = Number(options?.activeDays ?? user?.activeDays) || 0;
  const isEn = options?.locale === 'en';
  const totalTokens = Number(user?.metrics?.total ?? user?.tokens?.total) || 0;
  const toolCount = Object.entries(user?.tokens || {}).filter(([k, v]) => {
    if (k === 'total' || k === 'history') return false;
    const amt = typeof v === 'number' ? v : Number(v?.raw_total ?? v?.total) || 0;
    return amt > 0;
  }).length;
  const isGithubVerified = /avatars\.githubusercontent\.com\/u\/\d+/.test(String(user?.image || ''))
    && !String(user?.userId || '').startsWith('guest_');

  const badges = [];
  if (rank >= 1 && rank <= 3) {
    badges.push({ id: 'top3', tone: 'jade', label: isEn ? `Top ${rank}` : `Top ${rank} 领跑` });
  }
  if (totalTokens >= 10_000_000_000) {
    badges.push({ id: 'billion10', tone: 'ink', label: isEn ? '10B+ Club' : '百亿俱乐部' });
  } else if (totalTokens >= 1_000_000_000) {
    badges.push({ id: 'billion1', tone: 'ink', label: isEn ? '1B+ Builder' : '十亿实战' });
  } else if (totalTokens >= 100_000_000) {
    badges.push({ id: 'million100', tone: 'muted', label: isEn ? '100M+ Pioneer' : '破亿先锋' });
  }
  if (streak >= 7) {
    badges.push({ id: 'streak7', tone: 'jade', label: isEn ? `${streak}d Streak` : `连续 ${streak} 天` });
  } else if (activeDays >= 7) {
    badges.push({ id: 'active7', tone: 'jade', label: isEn ? `${activeDays}d Active` : `活跃 ${activeDays} 天` });
  }
  if (toolCount >= 2) {
    badges.push({ id: 'multiTool', tone: 'muted', label: isEn ? `${toolCount} Tools` : `${toolCount} 工具玩家` });
  }
  if (isGithubVerified) {
    badges.push({ id: 'verified', tone: 'verified', label: isEn ? 'GitHub' : 'GitHub 认证' });
  }
  if (user?.createdAt) {
    const createdMs = Date.parse(String(user.createdAt));
    if (Number.isFinite(createdMs) && createdMs < Date.parse('2026-09-01T00:00:00Z')) {
      badges.push({ id: 'earlyBird', tone: 'muted', label: isEn ? 'Early Member' : '早期成员' });
    }
  }
  return badges;
}

export function computeBoardBreakdowns(leaderboard = [], metric = 'total') {
  const toolMap = new Map();
  const modelMap = new Map();

  for (const user of leaderboard || []) {
    const uid = String(user?.userId || user?.name || '');
    for (const [tool, raw] of Object.entries(user?.tokens || {})) {
      if (tool === 'total' || tool === 'history') continue;
      const total = typeof raw === 'number' ? raw : Number(raw?.raw_total ?? raw?.total) || 0;
      if (total <= 0) continue;
      const norm = typeof raw === 'number' ? raw : Number(raw?.norm ?? raw?.total) || 0;
      const cost = typeof raw === 'number' ? 0 : Number(raw?.cost) || 0;
      const out = typeof raw === 'number' ? 0 : Number(raw?.out) || 0;
      const cacheRead = typeof raw === 'number' ? 0 : Number(raw?.cache_read) || 0;

      if (!toolMap.has(tool)) {
        toolMap.set(tool, {
          tool,
          label: toolDisplayName(tool),
          userSet: new Set(),
          total: 0,
          norm: 0,
          cost: 0,
          out: 0,
          cacheRead: 0,
        });
      }
      const tEntry = toolMap.get(tool);
      tEntry.userSet.add(uid);
      tEntry.total += total;
      tEntry.norm += norm;
      tEntry.cost += cost;
      tEntry.out += out;
      tEntry.cacheRead += cacheRead;

      const addModel = (mKey, mTotal, mNorm, mCost, mOut, mCacheRead) => {
        if (mTotal <= 0 && mCost <= 0) return;
        const canonical = normalizeModelId(mKey || tool).id;
        if (!modelMap.has(canonical)) {
          modelMap.set(canonical, {
            model: canonical,
            userSet: new Set(),
            toolSet: new Set(),
            total: 0,
            norm: 0,
            cost: 0,
            out: 0,
            cacheRead: 0,
          });
        }
        const mEntry = modelMap.get(canonical);
        mEntry.userSet.add(uid);
        mEntry.toolSet.add(tool);
        mEntry.total += mTotal;
        mEntry.norm += mNorm;
        mEntry.cost += mCost;
        mEntry.out += mOut;
        mEntry.cacheRead += mCacheRead;
      };

      const MODEL_AGNOSTIC_TOOLS = new Set([
        'cursor', 'cherry', 'kimi', 'openclaw', 'hermes', 'qorder', 'workbuddy', 'windsurf', 'copilot', 'aider',
      ]);
      const isModelAgnostic = MODEL_AGNOSTIC_TOOLS.has(String(tool || '').toLowerCase());

      const rawModels = raw && typeof raw === 'object' && raw.models && typeof raw.models === 'object'
        ? Object.entries(raw.models).filter(([, mv]) => (Number(mv?.total) || 0) > 0)
        : [];

      if (rawModels.length > 0 && !isModelAgnostic) {
        let attrTotal = 0;
        let attrNorm = 0;
        let attrCost = 0;
        let attrOut = 0;
        let attrCacheRead = 0;
        for (const [mKey, mv] of rawModels) {
          const mTotal = Number(mv?.total) || 0;
          const mNorm = Number(mv?.norm ?? mv?.total) || 0;
          const mCost = Number(mv?.cost) || 0;
          const mOut = Number(mv?.out) || 0;
          const mCacheRead = Number(mv?.cache_read) || 0;
          addModel(mKey, mTotal, mNorm, mCost, mOut, mCacheRead);
          attrTotal += mTotal;
          attrNorm += mNorm;
          attrCost += mCost;
          attrOut += mOut;
          attrCacheRead += mCacheRead;
        }
        const remTotal = Math.max(0, total - attrTotal);
        if (remTotal > 1) {
          // Keep unattributed remainder separate from observed models instead of
          // folding it into a tool-level pricing fallback model.
          addModel(
            'unknown',
            remTotal,
            Math.max(0, norm - attrNorm),
            Math.max(0, cost - attrCost),
            Math.max(0, out - attrOut),
            Math.max(0, cacheRead - attrCacheRead),
          );
        }
      } else {
        const explicitModel = !isModelAgnostic && raw && typeof raw === 'object' && typeof raw.model === 'string' && raw.model.trim()
          ? raw.model.trim()
          : 'unknown';
        addModel(explicitModel, total, norm, cost, out, cacheRead);
      }
    }
  }

  const scoreOf = (row) => Number(row[metric]) || 0;
  const totalToolScore = [...toolMap.values()].reduce((s, r) => s + scoreOf(r), 0);
  const totalModelScore = [...modelMap.values()].reduce((s, r) => s + scoreOf(r), 0);

  const tools = [...toolMap.values()]
    .map((r) => {
      const users = r.userSet.size;
      return {
        tool: r.tool,
        label: r.label,
        users,
        total: r.total,
        norm: r.norm,
        cost: r.cost,
        out: r.out,
        cacheRead: r.cacheRead,
        cacheRate: r.total > 0 ? Number(((r.cacheRead / r.total) * 100).toFixed(1)) : 0,
        avgPerUser: users > 0 ? Math.round(r.total / users) : 0,
        sharePct: totalToolScore > 0 ? Number(((scoreOf(r) / totalToolScore) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => scoreOf(b) - scoreOf(a) || b.total - a.total);

  const models = [...modelMap.values()]
    .map((r) => ({
      model: r.model,
      users: r.userSet.size,
      tools: [...r.toolSet].map(toolDisplayName),
      total: r.total,
      norm: r.norm,
      cost: r.cost,
      out: r.out,
      cacheRead: r.cacheRead,
      cacheRate: r.total > 0 ? Number(((r.cacheRead / r.total) * 100).toFixed(1)) : 0,
      sharePct: totalModelScore > 0 ? Number(((scoreOf(r) / totalModelScore) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => scoreOf(b) - scoreOf(a) || b.total - a.total);

  return { tools, models };
}

export function sortRankRows(rows = [], metric = 'total') {
  return [...rows].sort((left, right) => {
    const valueOf = (row) => {
      const value = row?.metrics?.[metric];
      return typeof value === 'number' && Number.isFinite(value)
        ? value
        : metricValue(row.aggregate || row, metric);
    };
    const metricDifference = valueOf(right) - valueOf(left);
    if (metricDifference) return metricDifference;
    return compareStrings(String(left.userId || ''), String(right.userId || ''));
  });
}
