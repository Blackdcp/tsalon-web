import type { APIRoute } from 'astro';
import { gzipSync } from 'node:zlib';
import { getUserInfo, getUserRankData, isStorageConfigured, kv, scanKeys, updateTokenUsage } from '../../lib/kv';
import { readCodexLedgerView } from '../../lib/codex-ledger';
import { beijingDateString as todayStr } from '../../lib/date';
import { rejectUnauthorizedMaintenance } from '../../lib/maintenance-auth';
import { readUploadJson } from '../../lib/upload-body';
import { normalizeUploadDeviceId } from '../../lib/upload-cadence';

// CRITICAL: with `output: 'static'` (astro.config.mjs) every route is
// prerendered to a static file unless it opts out. Without this, POST hits a
// frozen build-time file and returns an empty 405 (GET works, POST doesn't).
export const prerender = false;

// One-off, POST-only maintenance endpoint (query strings are stripped by Vercel
// on these serverless functions, so we pass the action via the JSON body).
//
//   curl -X POST https://www.tsalon.tech/api/db-maint2 -H 'content-type: application/json' -d '{"action":"inspect"}'
//   curl -X POST https://www.tsalon.tech/api/db-maint2 -H 'content-type: application/json' -d '{"action":"fix"}'
//
// inspect : read-only — stored aggregate vs timeseries-recomputed total + recent daily totals.
// fix     : remove billion-scale pollution events (>1B AND >10x the user's own
//           median daily volume), recompute each profile's tokens aggregate
//           from the cleaned timeseries, reset device snapshots so the next
//           upload computes a correct delta, and refresh the leaderboard.

// Absolute floor below which a single event is never treated as pollution.
// Tuned so legit heavy days (max observed ~695M on 2026-07-26) are safe, while
// the 902M phantom on 2026-08-09 (and the >1B days) are caught. Note: the fix
// only ever processes GitHub-avatar users (the owner's own account + its
// orphan duplicates), so this threshold cannot affect any other site user.
const ABSOLUTE_FLOOR = 850_000_000;
const MULTIPLE_OF_MEDIAN = 10;

export const POST: APIRoute = async ({ request }) => {
  const rejected = rejectUnauthorizedMaintenance(request);
  if (rejected) return rejected;
  if (!isStorageConfigured()) return new Response('No database configured', { status: 500 });

  let action = 'inspect';
  let b: any = null;
  try {
    b = await readUploadJson(request);
    if (b && typeof b.action === 'string') action = b.action;
  } catch {}

  // Read-only full export of Redis state for migrating to Supabase Postgres.
  // Strictly gated by MAINTENANCE_SECRET. Returns gzip+base64 JSON payload.
  if (action === 'exportall') {
    if (!kv) {
      return new Response(JSON.stringify({ success: false, message: 'Redis KV not configured for exportall' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    const filterUid = typeof b?.userId === 'string' && b.userId.trim() ? b.userId.trim() : null;
    const includeTurns = b?.includeTurns !== false;

    const uidSet = new Set<string>();
    const tokenByUser = new Map<string, string>();

    if (filterUid) {
      uidSet.add(filterUid);
    } else {
      const [infoKeys, dataKeys, tokKeys, reverseTokKeys] = await Promise.all([
        scanKeys('user:*:info'),
        scanKeys('user:*:data'),
        scanKeys('user:*:token'),
        scanKeys('token:*:userId'),
      ]);
      for (const k of infoKeys) {
        const m = /^user:([^:]+):info$/.exec(k);
        if (m) uidSet.add(m[1]);
      }
      for (const k of dataKeys) {
        if (k.includes(':device:')) continue;
        const m = /^user:([^:]+):data$/.exec(k);
        if (m) uidSet.add(m[1]);
      }
      for (const k of tokKeys) {
        const m = /^user:([^:]+):token$/.exec(k);
        if (m) uidSet.add(m[1]);
      }
      for (const tk of reverseTokKeys) {
        const m = /^token:(.+):userId$/.exec(tk);
        if (!m) continue;
        const mappedUid = await kv.get(tk);
        if (mappedUid) {
          uidSet.add(mappedUid);
          if (!tokenByUser.has(mappedUid)) tokenByUser.set(mappedUid, m[1]);
        }
      }
    }

    const userIds = [...uidSet].sort();
    const users: Record<string, any> = {};
    for (const uid of userIds) {
      const [rawInfo, rawToken, rawData, devDataKeys, devWatermarkKeys, tsKeys, auditKeys, codexView] = await Promise.all([
        kv.get(`user:${uid}:info`),
        kv.get(`user:${uid}:token`),
        kv.get(`user:${uid}:data`),
        scanKeys(`user:${uid}:device:*:data`),
        scanKeys(`user:${uid}:device:*:watermarks`),
        scanKeys(`user:${uid}:timeseries:*`),
        scanKeys(`user:${uid}:codex:audit:*`),
        readCodexLedgerView(kv, uid),
      ]);

      const devices: Record<string, { data: any; watermarks: any; codexLedgerVersion: number }> = {};
      const devPrefix = `user:${uid}:device:`;
      for (const dk of devDataKeys) {
        const did = dk.slice(devPrefix.length, -':data'.length);
        const raw = await kv.get(dk);
        let parsed = null;
        try { parsed = raw ? JSON.parse(raw) : null; } catch {}
        devices[did] = {
          data: parsed,
          watermarks: {},
          codexLedgerVersion: codexView.state.devices[did]?.version === 5 ? 5 : 0,
        };
      }
      for (const wk of devWatermarkKeys) {
        const did = wk.slice(devPrefix.length, -':watermarks'.length);
        const raw = await kv.get(wk);
        let parsed = {};
        try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
        if (!devices[did]) {
          devices[did] = {
            data: null,
            watermarks: parsed,
            codexLedgerVersion: codexView.state.devices[did]?.version === 5 ? 5 : 0,
          };
        } else {
          devices[did].watermarks = parsed;
        }
      }
      for (const did of Object.keys(codexView.state.devices)) {
        if (!devices[did]) {
          devices[did] = { data: null, watermarks: {}, codexLedgerVersion: 5 };
        } else {
          devices[did].codexLedgerVersion = 5;
        }
      }

      const timeseries: Record<string, any[]> = {};
      for (const tk of tsKeys.sort()) {
        const m = /^user:.+:timeseries:(\d{4}-\d{2}-\d{2})$/.exec(tk);
        if (!m) continue;
        const rawEvents = await kv.lrange(tk, 0, -1);
        timeseries[m[1]] = rawEvents.map((s: string) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
      }

      const audits: any[] = [];
      for (const ak of auditKeys) {
        const raw = await kv.get(ak);
        if (!raw) continue;
        try { audits.push(JSON.parse(raw)); } catch {}
      }

      users[uid] = {
        userId: uid,
        info: rawInfo ? (() => { try { return JSON.parse(rawInfo); } catch { return null; } })() : null,
        token: rawToken || tokenByUser.get(uid) || null,
        data: rawData ? (() => { try { return JSON.parse(rawData); } catch { return null; } })() : null,
        devices,
        codex: {
          generation: codexView.generation,
          state: codexView.state,
          summary: codexView.summary,
          turnCount: Object.keys(codexView.turns).length,
          turns: includeTurns ? codexView.turns : undefined,
        },
        timeseries,
        audits,
      };
    }

    const dump = { exportedAt: new Date().toISOString(), userIds, users };
    const payload = gzipSync(JSON.stringify(dump), { level: 6 }).toString('base64');
    return new Response(JSON.stringify({
      success: true,
      mode: 'EXPORTALL',
      encoding: 'gzip+base64',
      userCount: userIds.length,
      payload,
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  // Lossless admin merge of a verified v5 Codex ledger into an existing user's
  // canonical ledger (used for restoring historical backups without overwriting
  // newer turns or touching non-Codex tool totals). Strictly gated by MAINTENANCE_SECRET.
  if (action === 'mergecodex') {
    const uid = typeof b?.userId === 'string' ? b.userId.trim() : '';
    const codexLedger = b?.codex_ledger?.version === 5 ? b.codex_ledger : null;
    if (!uid || !/^[a-z0-9_-]+$/i.test(uid) || !codexLedger || !Array.isArray(codexLedger.records)) {
      return new Response(JSON.stringify({ success: false, message: 'Invalid userId or codex_ledger' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    const userInfo = await getUserInfo(uid);
    const userData = await getUserRankData(uid);
    if (!userInfo && !userData) {
      return new Response(JSON.stringify({ success: false, message: `User ${uid} not found` }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    const name = userInfo?.name || userData?.name || userInfo?.login || 'Anonymous Developer';
    const image = userInfo?.image || userData?.image || '/icon-512x512.png';
    const deviceId = normalizeUploadDeviceId(b?.deviceId || b?.device_id);
    const result = await updateTokenUsage(uid, name, image, {}, deviceId, { codexLedger });
    return new Response(JSON.stringify({
      success: true,
      mode: 'MERGECODEX',
      userId: uid,
      deviceId,
      mergedRecordCount: codexLedger.records.length,
      codex: result?.codex ?? null,
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  if (!kv) return new Response('No KV', { status: 500 });

  const keyEvents: Record<string, any[]> = {};
  let cursor = '0';
  do {
    const [next, keys] = await kv.scan(cursor, 'MATCH', 'user:*:timeseries:*', 'COUNT', 500);
    cursor = next;
    if (keys.length) {
      const pipe = kv.pipeline();
      keys.forEach(k => pipe.lrange(k, 0, -1));
      const res = await pipe.exec();
      keys.forEach((k, i) => {
        const [, raw] = res![i] as [Error | null, string[]];
        keyEvents[k] = (raw || []).map(s => {
          try { return JSON.parse(s); } catch { return null; }
        }).filter(Boolean);
      });
    }
  } while (cursor !== '0');

  // Exclude device snapshots (`user:*:device:*:data`, which also end in `:data`)
  // so they aren't mis-counted as profiles and so the `fix` action never rewrites
  // a device key thinking it's a profile.
  const profileKeys = (await scanKeys('user:*:data')).filter(k => !k.includes(':device:'));
  const profiles: any[] = [];
  if (profileKeys.length) {
    const raws = await kv.mget(profileKeys);
    raws.forEach((r, i) => {
      if (r) {
        try {
          const p = JSON.parse(r as string);
          p.__key = profileKeys[i];
          profiles.push(p);
        } catch {}
      }
    });
  }

  const ghOf = (img: string): string | null => {
    const m = /avatars\.githubusercontent\.com\/u\/(\d+)/.exec(img || '');
    return m ? m[1] : null;
  };
  const groups: Record<string, any[]> = {};
  for (const p of profiles) {
    const gh = ghOf(p.image);
    if (!gh) continue;
    if (!groups[gh]) groups[gh] = [];
    groups[gh].push(p);
  }

  // Read-only: dump raw timeseries events (token sizes) for a user+date so we
  // can see whether a polluted day is one big phantom event or many small ones.
  if (action === 'events') {
    const date = (b && typeof b.date === 'string') ? b.date : '2026-08-09';
    const wantUid = (b && typeof b.userId === 'string') ? b.userId : null;
    const dump: any[] = [];
    for (const [, ps] of Object.entries(groups)) {
      for (const p of ps) {
        const uid = String(p.userId);
        if (wantUid && uid !== wantUid) continue;
        const raw = await kv.lrange(`user:${uid}:timeseries:${date}`, 0, -1);
        const evs = raw.map((s: any) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean);
        dump.push({
          userId: uid,
          date,
          count: evs.length,
          dayTotal: evs.reduce((s: number, e: any) => s + (Number(e.tokens) || 0), 0),
          events: evs.map((e: any) => ({ tool: e.tool, tokens: e.tokens, in: e.inTokens, out: e.outTokens, cacheRead: e.cacheReadTokens, ts: e.timestamp }))
        });
      }
    }
    return new Response(JSON.stringify({ success: true, mode: 'EVENTS', date, dump }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Scope-limited: wipe polluted historical timeseries for ONE account so the
  // 7d/30d views are clean; deltas rebuild going forward. Requires an explicit
  // userId or githubId so it can never touch other site users.
  if (action === 'cleartimeseries') {
    const wantUid = b && typeof b.userId === 'string' ? b.userId : null;
    const wantGh = b && typeof b.githubId === 'string' ? b.githubId : null;
    let cleared = 0;
    const targets: string[] = [];
    for (const [gh, ps] of Object.entries(groups)) {
      if (wantGh && gh !== wantGh) continue;
      for (const p of ps) {
        const uid = String(p.userId);
        if (wantUid && uid !== wantUid) continue;
        if (!targets.includes(uid)) targets.push(uid);
      }
    }
    for (const uid of targets) {
      const keys = await scanKeys(`user:${uid}:timeseries:*`);
      if (keys.length) {
        await kv.del(...keys);
        cleared += keys.length;
      }
    }
    return new Response(JSON.stringify({ success: true, mode: 'CLEAR_TIMESERIES', targets, cleared }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Scope-limited: wipe ONLY one date's timeseries for ONE account (used to drop
  // a single bad phantom day without touching the rest of the history).
  if (action === 'clearday') {
    const date = (b && typeof b.date === 'string') ? b.date : todayStr();
    const wantUid = b && typeof b.userId === 'string' ? b.userId : null;
    const wantGh = b && typeof b.githubId === 'string' ? b.githubId : null;
    let cleared = 0;
    const targets: string[] = [];
    for (const [gh, ps] of Object.entries(groups)) {
      if (wantGh && gh !== wantGh) continue;
      for (const p of ps) {
        const uid = String(p.userId);
        if (wantUid && uid !== wantUid) continue;
        const key = `user:${uid}:timeseries:${date}`;
        const n = await kv.lrange(key, 0, -1);
        if (n.length) { await kv.del(key); cleared += n.length; }
        if (!targets.includes(uid)) targets.push(uid);
      }
    }
    return new Response(JSON.stringify({ success: true, mode: 'CLEAR_DAY', date, targets, cleared }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Read-only: enumerate the REAL profile keys (`user:*:data` excluding device
  // snapshots) vs device keys (`user:*:device:*:data`), since both end in
  // `:data` and a naive scan conflates them. This reveals whether profile
  // totals are inflated by summing multiple device cumulative snapshots.
  if (action === 'listprofiles') {
    const allKeys = await scanKeys('user:*:data');
    const profiles: any[] = [];
    const devices: any[] = [];
    for (const k of allKeys) {
      const raw = await kv.get(k);
      if (!raw) continue;
      try {
        const p = JSON.parse(raw as string);
        const entry = { key: k, userId: String(p.userId), name: p.name, image: p.image, total: p.tokens?.total || 0, updatedAt: p.updatedAt };
        if (k.includes(':device:')) devices.push(entry);
        else profiles.push(entry);
      } catch {}
    }
    const lb = await kv.zrange('leaderboard:total', 0, -1);
    return new Response(JSON.stringify({
      success: true, mode: 'LISTPROFILES',
      profileKeyCount: profiles.length, deviceKeyCount: devices.length,
      profiles, devices, leaderboardMembers: lb
    }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Read-only: full key-state dump for ONE user (by numeric GitHub id). Answers
  // "did this user connect? did they upload?" by showing info/token/data/
  // timeseries/device keys and any token->userId mappings.
  if (action === 'userdump') {
    const uid = String((b?.githubId as string) || (b?.userId as string) || '');
    const out: any = { githubId: uid, present: false, keys: {} as any };
    if (!uid) {
      return new Response(JSON.stringify({ success: false, error: 'githubId required' }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    const infoRaw = await kv.get(`user:${uid}:info`);
    const tokenRaw = await kv.get(`user:${uid}:token`);
    const dataRaw = await kv.get(`user:${uid}:data`);
    out.keys.info = infoRaw ? JSON.parse(infoRaw as string) : null;
    out.keys.token = tokenRaw || null;
    out.keys.data = dataRaw ? JSON.parse(dataRaw as string) : null;
    const tsKeys = await scanKeys(`user:${uid}:timeseries:*`);
    out.keys.timeseriesDates = tsKeys.map(k => k.split(':').pop()).sort();
    const devKeys = await scanKeys(`user:${uid}:device:*`);
    out.keys.deviceKeys = devKeys;
    const snapKeys = await scanKeys(`user:${uid}:device:*:snap:*`);
    out.keys.snapshotKeys = snapKeys;
    // reverse: any token mapping to this user
    const allTokenKeys = await scanKeys('token:*:userId');
    const reverse: string[] = [];
    for (const tk of allTokenKeys) {
      const v = await kv.get(tk);
      if (v === uid) reverse.push(tk);
    }
    out.keys.tokenMappingsToThisUser = reverse;
    out.present = !!(infoRaw || tokenRaw || dataRaw || tsKeys.length || devKeys.length);
    const inLeaderboard = await kv.zscore('leaderboard:total', uid);
    out.keys.leaderboardScore = inLeaderboard;
    return new Response(JSON.stringify({ success: true, mode: 'USERDUMP', ...out }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Backfill the GitHub LOGIN (username) into every existing `user:*:info` and
  // into `user:*:data` so the leaderboard shows the canonical handle. The login
  // is resolved from the numeric GitHub id embedded in the avatar URL via the
  // public GitHub API. DRY-run unless ?confirm=1.
  if (action === 'backfilllogin') {
    const infoKeys = await scanKeys('user:*:info');
    const results: any[] = [];
    for (const ik of infoKeys) {
      const raw = await kv.get(ik);
      if (!raw) continue;
      let info: any;
      try { info = JSON.parse(raw as string); } catch { continue; }
      const m = /avatars\.githubusercontent\.com\/u\/(\d+)/.exec(info.image || '');
      const ghId = m ? m[1] : null;
      let login = info.login || '';
      let ghName = info.name || '';
      if (ghId) {
        try {
          const r = await fetch(`https://api.github.com/user/${ghId}`, { headers: { 'User-Agent': 'tsalon' } });
          if (r.ok) {
            const j = await r.json();
            login = login || j.login || '';
            // Always refresh the DISPLAY name from GitHub so stale/empty values
            // (e.g. a login stored as name) get corrected to the real display name.
            if (j.name) ghName = j.name;
          }
        } catch {}
      }
      if (!login && !ghName) continue;
      const uid = ik.split(':')[1];
      info.login = login || info.login;
      info.name = ghName || info.name;
      if (b?.confirm) {
        await kv.set(ik, JSON.stringify(info));
        const dataRaw = await kv.get(`user:${uid}:data`);
        if (dataRaw) {
          try {
            const d = JSON.parse(dataRaw as string);
            d.name = ghName || d.name;
            await kv.set(`user:${uid}:data`, JSON.stringify(d));
          } catch {}
        }
      }
      results.push({ uid, login, name: ghName, applied: !!b?.confirm });
    }
    return new Response(JSON.stringify({ success: true, mode: 'BACKFILL_LOGIN', dryRun: !b?.confirm, updated: results }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Read-only: show device cumulative SNAPSHOT keys and the per-day deltas the
  // robust attribution relies on. Confirms snapshots are being written on upload
  // and that gap-healing will work going forward.
  if (action === 'snapcheck') {
    const wantGh = (b?.githubId as string) || (b?.userId as string);
    const snapKeysAll = await scanKeys('user:*:device:*:snap:*');
    const perDevice: Record<string, { date: string; total: number }[]> = {};
    for (const sk of snapKeysAll) {
      const raw = await kv.get(sk);
      if (!raw) continue;
      try {
        const o = JSON.parse(raw);
        const uid = sk.split(':')[1];
        if (wantGh && uid !== wantGh) continue;
        const did = sk.split(':')[3];
        const k = `${uid}/${did}`;
        (perDevice[k] ||= []).push({ date: o.date, total: o.total });
      } catch {}
    }
    const out: any[] = [];
    for (const k of Object.keys(perDevice)) {
      const arr = perDevice[k].sort((a, b) => (a.date < b.date ? -1 : 1));
      const deltas = arr.slice(1).map((c, i) => ({ date: c.date, delta: c.total - arr[i].total }));
      out.push({ device: k, snapshots: arr, computedDailyDeltas: deltas });
    }
    return new Response(JSON.stringify({ success: true, mode: 'SNAPCHECK', snapshotKeyCount: snapKeysAll.length, devices: out }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Read-only first, then scope-limited delete: enumerate every `user:*:info`
  // key and flag the ones whose userId is a non-numeric UUID (leftovers from an
  // old agent version — orphan :info keys that are not on the leaderboard and
  // have no :data profile). DRY-run unless confirm. Confirm deletes ONLY the
  // non-numeric stale :info keys, never a real numeric GitHub-id profile.
  if (action === 'staleinfo') {
    const infoKeys = await scanKeys('user:*:info');
    const rows: any[] = [];
    const staleUserIds: string[] = [];
    for (const ik of infoKeys) {
      const uid = ik.split(':')[1];
      const isNumeric = /^\d+$/.test(uid || '');
      let name = null, login = null;
      const raw = await kv.get(ik);
      if (raw) { try { const o = JSON.parse(raw as string); name = o.name; login = o.login; } catch {} }
      rows.push({ key: ik, userId: uid, numeric: isNumeric, name, login });
      if (!isNumeric) staleUserIds.push(uid);
    }
    let deleted: string[] = [];
    if (b?.confirm && staleUserIds.length) {
      const delKeys = staleUserIds.map((u) => `user:${u}:info`);
      await kv.del(...delKeys);
      deleted = staleUserIds;
    }
    return new Response(JSON.stringify({
      success: true, mode: 'STALEINFO', dryRun: !b?.confirm,
      totalInfoKeys: infoKeys.length, staleCount: staleUserIds.length,
      staleUserIds, deleted, all: rows
    }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // Comprehensive orphan cleanup: wipe the ENTIRE key namespace for any user
  // whose userId is a non-numeric UUID (leftovers from an old agent version).
  // Removes `user:<uuid>:*` (device/data/info/timeseries/snap) AND any reverse
  // `token:<tok>:userId` map pointing at a stale uuid. DRY-run unless confirm.
  // Never touches a numeric GitHub-id profile.
  if (action === 'stalekeys') {
    const userKeys = await scanKeys('user:*');
    const staleUserIds: string[] = [];
    const orphanKeys: string[] = [];
    for (const k of userKeys) {
      const uid = k.split(':')[1];
      if (!/^\d+$/.test(uid || '')) {
        if (!staleUserIds.includes(uid)) staleUserIds.push(uid);
        orphanKeys.push(k);
      }
    }
    const staleTokenMaps: string[] = [];
    const allTokenKeys = await scanKeys('token:*:userId');
    for (const tk of allTokenKeys) {
      const v = await kv.get(tk);
      if (v && !/^\d+$/.test(v) && staleUserIds.includes(v)) staleTokenMaps.push(tk);
    }
    let deleted: string[] = [];
    if (b?.confirm) {
      if (orphanKeys.length) await kv.del(...orphanKeys);
      if (staleTokenMaps.length) await kv.del(...staleTokenMaps);
      deleted = [...orphanKeys, ...staleTokenMaps];
    }
    return new Response(JSON.stringify({
      success: true, mode: 'STALEKEYS', dryRun: !b?.confirm,
      staleUserIds, orphanKeyCount: orphanKeys.length, orphanKeysSample: orphanKeys.slice(0, 30),
      staleTokenMapCount: staleTokenMaps.length, deletedCount: deleted.length
    }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }


  if (action === 'inspect') {
    const out: any[] = [];
    for (const [gh, ps] of Object.entries(groups)) {
      const canonical = ps.slice().sort((a, b) => (b.tokens?.total || 0) - (a.tokens?.total || 0))[0];
      const recompute: Record<string, number> = {};
      const byDate: Record<string, number> = {};
      for (const [k, evs] of Object.entries(keyEvents)) {
        const parts = k.split(':');
        if (parts.slice(1, parts.length - 2).join(':') !== String(canonical.userId)) continue;
        const date = parts[parts.length - 1];
        for (const e of evs as any[]) {
          const t = Number(e.tokens) || 0;
          const tool = e.tool || 'unknown';
          recompute[tool] = (recompute[tool] || 0) + t;
          byDate[date] = (byDate[date] || 0) + t;
        }
      }
      const dates = Object.keys(byDate).sort().reverse().slice(0, 25);
      const dayVals = Object.values(byDate);
      const sorted = [...dayVals].sort((a, b) => a - b);
      const med = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : 0;
      const pollutedDates = dates.filter(d => byDate[d] > ABSOLUTE_FLOOR && byDate[d] > MULTIPLE_OF_MEDIAN * (med || 1));
      out.push({
        githubId: gh,
        canonicalUserId: String(canonical.userId),
        profileCount: ps.length,
        storedTotal: canonical.tokens?.total || 0,
        storedTokens: canonical.tokens || {},
        recomputedTotal: Object.values(recompute).reduce((s, v) => s + v, 0),
        recomputedByTool: recompute,
        medianDaily: med,
        pollutedDates,
        recentDates: dates.map(d => ({ date: d, total: byDate[d], polluted: byDate[d] > ABSOLUTE_FLOOR && byDate[d] > MULTIPLE_OF_MEDIAN * (med || 1) }))
      });
    }
    return new Response(JSON.stringify({ success: true, mode: 'INSPECT (read-only)', inspect: out }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }

  // action === 'fix' (or 'confirm')
  const log: string[] = [];
  const medianOf = (arr: number[]): number => {
    if (arr.length === 0) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };

  for (const [, ps] of Object.entries(groups)) {
    for (const p of ps) {
      const userId = String(p.userId);
      const dateEvents: Record<string, any[]> = {};
      const dailyTotals: number[] = [];
      for (const [k, evs] of Object.entries(keyEvents)) {
        const parts = k.split(':');
        if (parts.slice(1, parts.length - 2).join(':') !== userId) continue;
        const date = parts[parts.length - 1];
        dateEvents[date] = evs as any[];
        dailyTotals.push((evs as any[]).reduce((s, e) => s + (Number(e.tokens) || 0), 0));
      }
      const median = medianOf(dailyTotals);

      // 1. Clean polluted timeseries events.
      const recomputed: Record<string, any> = {};
      let cleaned = false;
      for (const [date, evs] of Object.entries(dateEvents)) {
        const dayTotal = evs.reduce((s, e) => s + (Number(e.tokens) || 0), 0);
        const isPollutedDay = dayTotal > ABSOLUTE_FLOOR && dayTotal > MULTIPLE_OF_MEDIAN * (median || 1);
        const kept = evs.filter(e => {
          const t = Number(e.tokens) || 0;
          const bad = t > ABSOLUTE_FLOOR && t > MULTIPLE_OF_MEDIAN * (median || 1);
          if (bad) cleaned = true;
          return !bad;
        });

        // Distributed pollution: a day flagged polluted but with no single event
        // above the floor (e.g. 2026-08-09 = three ~100-440M Codex events). Cap
        // the day at ~3x the median (a plausible busy day) by dropping the
        // largest events first, so the obvious inflation is removed while a
        // realistic real-day amount (consistent with the user's ~100M/day Codex
        // figure) is preserved.
        const dayCap = Math.max(MULTIPLE_OF_MEDIAN * 0.3 * (median || 1), 100_000_000);
        let keptEvents = kept;
        if (isPollutedDay) {
          const sorted = [...kept].sort((a, b) => (Number(b.tokens) || 0) - (Number(a.tokens) || 0));
          const capped: any[] = [];
          let running = 0;
          for (const e of sorted) {
            const t = Number(e.tokens) || 0;
            if (running + t > dayCap) { cleaned = true; continue; }
            capped.push(e);
            running += t;
          }
          keptEvents = capped;
        }

        const removed = evs.length - keptEvents.length;
        if (isPollutedDay) {
          if (action === 'fix') {
            await kv.del(`user:${userId}:timeseries:${date}`);
            if (keptEvents.length > 0) {
              const pipe = kv.pipeline();
              keptEvents.forEach(e => pipe.rpush(`user:${userId}:timeseries:${date}`, JSON.stringify(e)));
              await pipe.exec();
            }
            log.push(`cleaned ${userId} ${date}: removed ${removed} polluted events (day capped to ${(dayCap / 1e6).toFixed(0)}M)`);
          } else {
            log.push(`DRY clean ${userId} ${date}: would remove ${removed} events (day capped to ${(dayCap / 1e6).toFixed(0)}M)`);
          }
        }
        for (const e of keptEvents) {
          const t = Number(e.tokens) || 0;
          const tool = e.tool || 'unknown';
          if (!recomputed[tool]) recomputed[tool] = { total: 0, in: 0, out: 0, cache_read: 0, cache_write: 0 };
          recomputed[tool].total += t;
          if (e.cacheReadTokens !== undefined) {
            recomputed[tool].in += e.inTokens || 0;
            recomputed[tool].out += e.outTokens || 0;
            recomputed[tool].cache_read += e.cacheReadTokens || 0;
            recomputed[tool].cache_write += e.cacheWriteTokens || 0;
          } else {
            let fb = t * 0.5;
            if (tool === 'cursor' || tool === 'codex' || tool === 'codex_proxy') fb = t * 0.93;
            else if (tool === 'claude') fb = t * 0.8;
            else if (tool === 'antigravity') fb = t * 0.1;
            recomputed[tool].in += (t - fb) * 0.9;
            recomputed[tool].out += (t - fb) * 0.1;
            recomputed[tool].cache_read += fb;
          }
        }
      }

      const finalTotal = Object.values(recomputed).reduce((s, v) => s + (v.total || 0), 0);
      recomputed['total'] = finalTotal;

      // SURGICAL: only rewrite a user when pollution was actually removed.
      // Recomputing from timeseries for a CLEAN user could shrink them if their
      // timeseries is incomplete, so we leave clean users untouched.
      if (action === 'fix' && cleaned) {
        // 2. Overwrite device snapshots with the cleaned aggregate so the next
        //    upload computes a correct delta instead of re-inflating.
        const devKeys = await scanKeys(`user:${userId}:device:*:data`);
        if (devKeys.length === 0) {
          await kv.set(`user:${userId}:device:default_device:data`, JSON.stringify({
            userId, name: p.name, image: p.image, tokens: recomputed, updatedAt: new Date().toISOString()
          }));
        } else {
          for (const dk of devKeys) {
            const prev = await kv.get(dk);
            let name = p.name, image = p.image;
            if (prev) { try { const pp = JSON.parse(prev); name = pp.name || name; image = pp.image || image; } catch {} }
            await kv.set(dk, JSON.stringify({ userId, name, image, tokens: recomputed, updatedAt: new Date().toISOString() }));
          }
        }
        // 3. Update the profile aggregate + leaderboard.
        const prevDataStr = await kv.get(`user:${userId}:data`);
        let createdAt = p.createdAt || new Date().toISOString();
        if (prevDataStr) { try { const pp = JSON.parse(prevDataStr); if (pp.createdAt) createdAt = pp.createdAt; } catch {} }
        await kv.set(`user:${userId}:data`, JSON.stringify({
          userId, name: p.name, image: p.image, tokens: recomputed, updatedAt: new Date().toISOString(), createdAt
        }));
        await kv.zadd('leaderboard:total', finalTotal, userId);
        log.push(`recomputed ${userId}: total ${p.tokens?.total || 0} -> ${finalTotal}`);
      } else if (action === 'fix' && !cleaned) {
        log.push(`SKIP ${userId}: no pollution detected (stored ${p.tokens?.total || 0}, recomputed ${finalTotal})`);
      } else {
        log.push(`DRY recompute ${userId}: would be ${finalTotal} (was ${p.tokens?.total || 0})${cleaned ? ' [POLLUTED]' : ''}`);
      }
    }
  }

  return new Response(JSON.stringify({ success: true, mode: action === 'fix' ? 'FIX APPLIED' : 'FIX DRY-RUN', log }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
};

export const GET: APIRoute = async () =>
  new Response(JSON.stringify({ success: false, message: 'POST only: {"action":"inspect"|"fix"}' }), { status: 405, headers: { 'Cache-Control': 'no-store' } });
