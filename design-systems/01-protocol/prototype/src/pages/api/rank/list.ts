import type { APIRoute } from 'astro';
import { getLeaderboard, getGlobalStats } from '../../../lib/kv';
import { beijingDateTimeString } from '../../../lib/date';
import { PRICING_SNAPSHOT_DATE } from '../../../lib/token-pricing.mjs';
import { computeBoardBreakdowns, resolveRankQuery } from '../../../lib/tokenrank-domain.mjs';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  try {
    const { time, metric } = resolveRankQuery(new URL(request.url).searchParams);
    const leaderboard = await getLeaderboard(100, time, metric);
    const stats = await getGlobalStats(leaderboard, metric);
    const breakdowns = computeBoardBreakdowns(leaderboard, metric);

    return new Response(JSON.stringify({
      success: true,
      time,
      metric,
      pricing_snapshot_date: PRICING_SNAPSHOT_DATE,
      updatedAtBeijing: beijingDateTimeString(),
      data: {
        leaderboard,
        stats,
        tools: breakdowns.tools,
        models: breakdowns.models,
      }
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=30, must-revalidate',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=1800',
      }
    });
  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ success: false, message: 'Server error' }), { status: 500 });
  }
};
