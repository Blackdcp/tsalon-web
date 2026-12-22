import assert from 'node:assert/strict';
import test from 'node:test';

import * as domain from '../src/lib/tokenrank-domain.mjs';

test('metric selector ranks the same rows by the selected value', () => {
  const rows = [
    { userId: 'cache-heavy', metrics: { total: 1_000, norm: 100, cost: 1 } },
    { userId: 'fresh-heavy', metrics: { total: 500, norm: 400, cost: 2 } },
  ];

  assert.deepEqual(domain.sortRankRows(rows, 'total').map((row) => row.userId), ['cache-heavy', 'fresh-heavy']);
  assert.deepEqual(domain.sortRankRows(rows, 'norm').map((row) => row.userId), ['fresh-heavy', 'cache-heavy']);
  assert.deepEqual(domain.sortRankRows(rows, 'cost').map((row) => row.userId), ['fresh-heavy', 'cache-heavy']);
});

test('canonical events aggregate total norm and cost from the same rows', () => {
  const aggregate = domain.aggregateRankEvents([
    { tool: 'codex', tokens: 60, rawTokens: 100, normTokens: 40, costUsd: 0.25 },
    { tool: 'claude', tokens: 50, normTokens: 45, costUsd: 0.75 },
  ]);

  assert.deepEqual(aggregate.metrics, { total: 150, norm: 85, cost: 1 });
  assert.equal(aggregate.tokens.total, 150);
  assert.equal(aggregate.tokens.codex.total, 100);
  assert.equal(aggregate.tokens.codex.norm, 40);
  assert.equal(aggregate.tokens.codex.cost, 0.25);
  assert.equal(aggregate.tokens.claude.total, 50);
  assert.equal(aggregate.tokens.claude.norm, 45);
  assert.equal(aggregate.tokens.claude.cost, 0.75);
});

test('legacy non-Codex window events derive missing norm and cost centrally', () => {
  const aggregate = domain.aggregateRankEvents([
    {
      tool: 'claude', model: 'claude', tokens: 1_000_000, rawTokens: 1_000_000,
      cacheReadTokens: 400_000, cacheWriteTokens: 0,
    },
  ]);

  assert.deepEqual(aggregate.metrics, { total: 1_000_000, norm: 600_000, cost: 3.12 });
});

test('rank query defaults to 7d total and preserves legacy cost mode', () => {
  assert.deepEqual(domain.resolveRankQuery(new URLSearchParams()), { time: '7d', metric: 'total' });
  assert.deepEqual(domain.resolveRankQuery(new URLSearchParams('time=today&metric=norm')), { time: 'today', metric: 'norm' });
  assert.deepEqual(domain.resolveRankQuery(new URLSearchParams('time=invalid&metric=invalid&mode=cost')), { time: '7d', metric: 'cost' });
});

test('lifetime profile metrics preserve total tokens and sum norm and cost by tool', () => {
  const metrics = domain.rankMetricsFromTokens({
    total: 300,
    codex: { total: 200, norm: 80, cost: 1.25 },
    claude: { total: 100, norm: 90, cost: 2.5 },
  });

  assert.deepEqual(metrics, { total: 300, norm: 170, cost: 3.75 });
});

test('non-Codex tools derive norm and estimated cost from central pricing', () => {
  const claude = domain.normalizeToolTokens('claude', {
    total: 1_000_000,
    cache_read: 400_000,
    cache_write: 0,
  });

  assert.equal(claude.norm, 600_000);
  assert.equal(claude.cost, 3.12);
  assert.equal(claude.pricing_estimated, true);
  assert.equal(claude.model, 'claude-3-5-sonnet');
});

test('secondary leaderboard metric follows the product contract', () => {
  assert.equal(domain.secondaryRankMetric('total'), 'cost');
  assert.equal(domain.secondaryRankMetric('norm'), 'total');
  assert.equal(domain.secondaryRankMetric('cost'), 'total');
});

test('an empty event window reports no activity instead of fabricating a day', () => {
  assert.deepEqual(domain.summarizeRankWindow([], 'total'), {
    metrics: { total: 0, norm: 0, cost: 0 },
    selected: 0,
    cacheRead: 0,
    cacheRate: 0,
    hasEvents: false,
  });
});

test('personal page presentation never leaks lifetime tools or composition into an empty period', () => {
  const profileTokens = {
    total: 1_000,
    claude: { total: 1_000, in: 900, out: 100, cache_read: 400, cache_write: 0 },
  };

  assert.deepEqual(domain.personalRankPresentation('today', [], profileTokens), {
    toolsUsed: 0,
    inTokens: 0,
    outTokens: 0,
    cacheRead: 0,
    cacheWrite: 0,
  });
  assert.deepEqual(domain.personalRankPresentation('all', [], profileTokens), {
    toolsUsed: 1,
    inTokens: 500,
    outTokens: 100,
    cacheRead: 400,
    cacheWrite: 0,
  });
});

test('period and lifetime compositions count cached input once and ignore zero tools', () => {
  const event = { tool:'codex', source:'codex-ledger-v5', rawTokens:1000, normTokens:600,
    inTokens:500, outTokens:100, cacheReadTokens:400, cacheWriteTokens:0, costUsd:1 };
  const aggregate = domain.aggregateRankEvents([event]);
  aggregate.tokens.empty = { total:0, in:0, out:0 };
  assert.equal(aggregate.tokens.codex.in, 900);
  const period = domain.personalRankPresentation('30d', [event], {});
  const lifetime = domain.personalRankPresentation('all', [], aggregate.tokens);
  assert.deepEqual(lifetime, period);
  assert.equal(period.inTokens + period.outTokens + period.cacheRead + period.cacheWrite, 1000);
  assert.equal(lifetime.toolsUsed, 1);
});


test('model breakdown preserves measured models and empty periods never borrow lifetime usage', () => {
  const profile = {total:1000,codex:{total:1000,norm:500,cost:2,models:{'gpt-a':{total:700,norm:300,cost:1.5},'gpt-b':{total:300,norm:200,cost:0.5}}}};
  assert.deepEqual(domain.rankBreakdowns('today',[],profile),{tools:{},models:{}});
  assert.deepEqual(domain.rankBreakdowns('all',[],profile),{tools:{codex:1000},models:{'gpt-a':700,'gpt-b':300}});
  assert.deepEqual(domain.rankBreakdowns('all',[],profile,'cost'),{tools:{codex:2},models:{'gpt-a':1.5,'gpt-b':0.5}});
});

test('legacy net-input uploads derive inclusive input and cache pricing from total minus output', () => {
  const normalized=domain.normalizeToolTokens('claude',{total:1000,in:200,out:100,cache_read:700,cache_write:0});
  assert.equal(normalized.in,900);
  assert.equal(normalized.norm,300);
  assert.equal(normalized.in+normalized.out,1000);
  assert.ok(normalized.cost>0);
});

test('expandDailyHistoryEvents splits multi-model days, merges canonical aliases, and aggregateRankEvents deduplicates per (tool, model, day)', () => {
  const sig = 'b'.repeat(64);
  const expanded = domain.expandDailyHistoryEvents('antigravity', {
    total: 1_000_000,
    in: 950_000,
    out: 50_000,
    cache_read: 800_000,
    cache_write: 0,
    day_signature: sig,
    models: {
      'gemini-4-neon': { total: 400_000, in: 380_000, out: 20_000, cache_read: 320_000, cache_write: 0 },
      'gemini-4-neon-s': { total: 200_000, in: 190_000, out: 10_000, cache_read: 160_000, cache_write: 0 },
      'gemini-4-carbon': { total: 400_000, in: 380_000, out: 20_000, cache_read: 320_000, cache_write: 0 },
    },
  }, 'unknown');

  assert.equal(expanded.length, 2, 'neon + neon-s must merge into one canonical gemini-4-neon row');
  const byModel = Object.fromEntries(expanded.map((e) => [e.model, e]));
  assert.equal(byModel['gemini-4-neon'].total, 600_000);
  assert.equal(byModel['gemini-4-carbon'].total, 400_000);

  const dayTs = Date.parse('2026-12-20T00:00:00Z');
  const events = [
    // Device A emits both models with the same day_signature
    ...expanded.map((e) => ({
      timestamp: dayTs, tool: 'antigravity', model: e.model,
      tokens: e.total, rawTokens: e.total, normTokens: e.norm,
      inTokens: e.in, outTokens: e.out, cacheReadTokens: e.cache_read, cacheWriteTokens: 0,
      costUsd: e.cost, daySignature: sig,
    })),
    // Synced Device B emits the exact same day -> must be deduplicated without dropping the 2nd model!
    ...expanded.map((e) => ({
      timestamp: dayTs, tool: 'antigravity', model: e.model,
      tokens: e.total, rawTokens: e.total, normTokens: e.norm,
      inTokens: e.in, outTokens: e.out, cacheReadTokens: e.cache_read, cacheWriteTokens: 0,
      costUsd: e.cost, daySignature: sig,
    })),
  ];

  const agg = domain.aggregateRankEvents(events);
  assert.equal(agg.metrics.total, 1_000_000);
  assert.equal(agg.tokens.antigravity.models['gemini-4-neon'].total, 600_000);
  assert.equal(agg.tokens.antigravity.models['gemini-4-carbon'].total, 400_000);
  assert.equal(agg.activeDays, 1);
});

test('computeUserBadges and computeBoardBreakdowns derive truthful milestones, tools, and models', () => {
  const rows = [
    {
      userId: '154967851',
      name: 'Black.',
      image: 'https://avatars.githubusercontent.com/u/154967851?v=4',
      createdAt: '2026-08-01T00:00:00Z',
      activeDays: 7,
      metrics: { total: 5_500_000_000, norm: 500_000_000, cost: 250 },
      tokens: {
        total: 5_500_000_000,
        antigravity: {
          total: 4_000_000_000, norm: 300_000_000, cost: 150, out: 50_000_000, cache_read: 3_700_000_000,
          models: { 'gemini-4-neon': { total: 3_000_000_000, norm: 200_000_000, cost: 100 }, 'gemini-4-carbon': { total: 1_000_000_000, norm: 100_000_000, cost: 50 } },
        },
        codex: {
          total: 1_500_000_000, norm: 200_000_000, cost: 100, out: 30_000_000, cache_read: 1_300_000_000,
          models: { 'gpt-5.6-sol': { total: 1_500_000_000, norm: 200_000_000, cost: 100 } },
        },
      },
    },
    {
      userId: 'guest_abc123def456',
      name: 'GuestDev',
      image: '/icon-512x512.png',
      metrics: { total: 200_000_000, norm: 40_000_000, cost: 12 },
      tokens: {
        total: 200_000_000,
        claude: { total: 200_000_000, norm: 40_000_000, cost: 12, out: 10_000_000, cache_read: 160_000_000, model: 'claude-opus-5-5' },
      },
    },
  ];

  const blackBadges = domain.computeUserBadges(rows[0], { rank: 1, locale: 'zh' }).map((b) => b.id);
  assert.ok(blackBadges.includes('top3'));
  assert.ok(blackBadges.includes('billion1'));
  assert.ok(blackBadges.includes('active7'));
  assert.ok(blackBadges.includes('multiTool'));
  assert.ok(blackBadges.includes('verified'));
  assert.ok(blackBadges.includes('earlyBird'));

  const guestBadges = domain.computeUserBadges(rows[1], { rank: 2, locale: 'en' }).map((b) => b.id);
  assert.ok(guestBadges.includes('million100'));
  assert.equal(guestBadges.includes('verified'), false);

  const board = domain.computeBoardBreakdowns(rows, 'total');
  assert.equal(board.tools[0].tool, 'antigravity');
  assert.equal(board.models[0].model, 'gemini-4-neon');
  assert.equal(board.models.find((m) => m.model === 'claude-opus-5-5')?.users, 1);

  // Byte-estimated / model-agnostic tools (e.g. Cursor) must NOT inflate named models on the Model Board.
  const cursorBoard = domain.computeBoardBreakdowns([{
    userId: 'cursor-dev',
    name: 'CursorDev',
    metrics: { total: 500_000, norm: 500_000, cost: 2 },
    tokens: { total: 500_000, cursor: { total: 500_000, norm: 500_000, cost: 2, model: 'gpt-5.6-sol' } },
  }], 'total');
  assert.equal(cursorBoard.models.find((m) => m.model === 'gpt-5.6-sol'), undefined);
  assert.equal(cursorBoard.models[0].model, 'unknown');
});
