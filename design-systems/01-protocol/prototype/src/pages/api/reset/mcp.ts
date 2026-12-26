import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { buildEventsJsonPayload, normalizeCitySlug } from '../../../lib/events-feed';
import { getResetRadarData } from '../../../lib/reset-radar';
import { calculateResetWindow } from '../../../lib/reset-window';
import { computeMonthlyBreakdown } from '../../../lib/cost-calculator.mjs';
import { PRICING_SNAPSHOT_DATE } from '../../../lib/token-pricing.mjs';

export const prerender = false;

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version',
  'Cache-Control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600',
};

const TOOLS = [
  {
    name: 'get_reset_forecast',
    description:
      'Get latest verified quota reset events, bonus reset cards, historical cadence reference points, and 30-day statistics for OpenAI Codex, Anthropic Claude, and xAI Grok from T Salon WhenReset Radar.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: {
          type: 'string',
          enum: ['all', 'codex', 'claude', 'grok', 'google'],
          description: 'Filter by AI coding provider (default: all)',
        },
      },
    },
  },
  {
    name: 'calculate_5h_window',
    description:
      'Calculate the assumed 5-hour rolling window recovery timestamp in Beijing time (UTC+8) from a known first-message timestamp (YYYY-MM-DDTHH:mm).',
    inputSchema: {
      type: 'object',
      properties: {
        knownStartBeijing: {
          type: 'string',
          description: 'Known window start in Beijing time, formatted as YYYY-MM-DDTHH:mm',
        },
      },
      required: ['knownStartBeijing'],
    },
  },
  {
    name: 'estimate_coding_model_cost',
    description:
      'Calculate and compare exact monthly API-equivalent costs across December 2026 frontier AI coding models (Claude Opus 5.6, Claude Sonnet 5.6, OpenAI GPT-6.3 Astra including its >272k 2x cliff, Google Gemini Helium, and DeepSeek V4.1 Flash Off-Peak) given daily raw tokens, prompt cache hit rate, output share, and single-turn context size.',
    inputSchema: {
      type: 'object',
      properties: {
        dailyMillions: {
          type: 'number',
          description: 'Daily raw token volume in millions (default: 25, e.g. 25 = 25M tokens/day)',
        },
        cacheRatePct: {
          type: 'number',
          description: 'Prompt cache read hit percentage from 0 to 95 (default: 85)',
        },
        outputRatePct: {
          type: 'number',
          description: 'Output + thinking token percentage from 0.5 to 30 (default: 2)',
        },
        activeDays: {
          type: 'number',
          description: 'Active coding days per month from 1 to 31 (default: 22)',
        },
        contextTokensK: {
          type: 'number',
          description: 'Typical single-turn input context in thousands of tokens (default: 180; crossing 272 triggers GPT-6.3 Astra 2x input/cache and 1.5x output full-request repricing)',
        },
      },
    },
  },
  {
    name: 'list_tsalon_events',
    description:
      'List upcoming open-registration and past T Salon developer events, hackathons, and tech salons in China and online with dates, venues, ticket tiers, prize pools, observers, and direct Huodongxing registration links.',
    inputSchema: {
      type: 'object',
      properties: {
        city: {
          type: 'string',
          description: 'Filter by city name or citySlug (e.g. shanghai, beijing, shenzhen, online). Defaults to all.',
        },
        status: {
          type: 'string',
          enum: ['open', 'all'],
          description: 'Filter by registration status: open (upcoming/accepting signups, default) or all',
        },
        lang: {
          type: 'string',
          enum: ['zh', 'en'],
          description: 'Response language for event titles, summaries, and FAQs (default: zh)',
        },
      },
    },
  },
];

export const OPTIONS: APIRoute = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const GET: APIRoute = async () => {
  return new Response(
    JSON.stringify(
      {
        name: 'tsalon-whenreset-mcp',
        version: '1.3.0',
        protocol: 'mcp-streamable-http',
        endpoint: 'https://www.tsalon.tech/api/reset/mcp/',
        documentation: 'https://www.tsalon.tech/whenreset/',
        attribution: 'Data: T Salon WhenReset Radar (https://www.tsalon.tech/whenreset/) & WhenReset.dev',
        tools: TOOLS,
        claudeCodeConfig: {
          mcpServers: {
            'tsalon-whenreset': {
              type: 'http',
              url: 'https://www.tsalon.tech/api/reset/mcp/',
            },
          },
        },
      },
      null,
      2
    ),
    { status: 200, headers: CORS_HEADERS }
  );
};

export const POST: APIRoute = async ({ request }) => {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const id = body?.id ?? null;
  const method = body?.method;

  if (method === 'initialize') {
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'tsalon-whenreset-mcp', version: '1.3.0' },
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  if (method === 'notifications/initialized') {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === 'tools/list') {
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id, result: { tools: TOOLS } }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  if (method === 'tools/call') {
    const toolName = body?.params?.name;
    const args = body?.params?.arguments || {};

    if (toolName === 'calculate_5h_window') {
      const calc = calculateResetWindow(String(args.knownStartBeijing || ''), true);
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  calc
                    ? {
                        valid: true,
                        knownStartBeijing: args.knownStartBeijing,
                        assumedEndBeijing: calc.endBeijing,
                        assumedEndIso: calc.endIso,
                        note: 'Assumes an exact 5-hour rolling window from the first request in the cycle.',
                        source: 'https://www.tsalon.tech/whenreset/claude-5-hour-calculator/',
                      }
                    : {
                        valid: false,
                        error: 'Invalid knownStartBeijing format. Expected YYYY-MM-DDTHH:mm in UTC+8.',
                      },
                  null,
                  2
                ),
              },
            ],
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (toolName === 'estimate_coding_model_cost') {
      const ctxK = Math.max(4, Math.min(1000, Number(args.contextTokensK) || 180));
      const breakdown = computeMonthlyBreakdown({
        dailyMillions: args.dailyMillions ?? 25,
        cacheRatePct: args.cacheRatePct ?? 85,
        outputRatePct: args.outputRatePct ?? 2,
        activeDays: args.activeDays ?? 22,
      });
      const astraLong = ctxK > 272;
      const models = breakdown.models.map((m: any) => {
        if (m.id === 'gpt-6.3-astra' && astraLong) {
          const inputCost = m.inputCost * 2;
          const cacheCost = m.cacheCost * 2;
          const outputCost = m.outputCost * 1.5;
          return {
            id: 'gpt-6.3-astra-long',
            label: 'OpenAI GPT-6.3 Astra (>272k Long-Context Tier)',
            subTier: m.subTier,
            monthlyUsd: Number((inputCost + cacheCost + outputCost).toFixed(2)),
            cliffTriggered: true,
          };
        }
        return {
          id: m.id,
          label: m.label,
          subTier: m.subTier,
          monthlyUsd: Number(m.totalCost.toFixed(2)),
        };
      });
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    pricingSnapshotDate: PRICING_SNAPSHOT_DATE,
                    workload: {
                      dailyMillions: breakdown.daily,
                      activeDays: breakdown.days,
                      monthlyRawMillions: breakdown.monthlyRawM,
                      cacheRatePct: breakdown.cachePct,
                      freshInputPct: breakdown.inPct,
                      outputAndThinkingPct: breakdown.outPct,
                      contextTokensK: ctxK,
                      astra272kCliffActive: astraLong,
                    },
                    estimates: models,
                    sources: {
                      calculator: 'https://www.tsalon.tech/en/calculator/',
                      teamBudget: 'https://www.tsalon.tech/en/calculator/team-budget/',
                      frontierBenchmark: 'https://www.tsalon.tech/en/compare/claude-opus-5-6-vs-gpt-6-3-astra/',
                    },
                  },
                  null,
                  2
                ),
              },
            ],
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (toolName === 'list_tsalon_events') {
      const lang = String(args.lang || 'zh').toLowerCase() === 'en' ? 'en' : 'zh';
      const statusFilter = String(args.status || 'open').toLowerCase() === 'all' ? 'all' : 'open';
      const cityFilter = String(args.city || 'all').toLowerCase();
      const rawEvents = await getCollection(lang === 'en' ? 'eventsEn' : 'events', ({ data }) => !data.draft);
      const feed = buildEventsJsonPayload(rawEvents, lang, 'https://www.tsalon.tech');
      const pool = statusFilter === 'all' ? [...feed.upcoming, ...feed.past] : feed.upcoming;
      const filtered =
        cityFilter && cityFilter !== 'all'
          ? pool.filter((ev) => ev.citySlug === normalizeCitySlug(cityFilter))
          : pool;

      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    source: 'T Salon',
                    lang,
                    filters: { city: cityFilter, status: statusFilter },
                    count: filtered.length,
                    events: filtered,
                    feeds: feed.discovery,
                  },
                  null,
                  2
                ),
              },
            ],
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (toolName === 'get_reset_forecast') {
      const radar = await getResetRadarData();
      const providerArg = String(args.provider || 'all').toLowerCase();
      const summaryFor = (p: any) => ({
        provider: p.provider,
        name: p.name,
        lastGlobalResetBeijing: `${p.lastReset.dateBeijing} ${p.lastReset.timeBeijing}`.trim(),
        sinceLastReset: p.sinceLastReset.textEn,
        resetsPast30d: p.resets30d,
        cardsPast30d: p.cards30d,
        medianGlobalGapDays: p.typicalGapDays,
        historicalReferenceNextBeijing: `${p.nextEstimated.dateBeijing} ${p.nextEstimated.timeBeijing}`.trim(),
        historicalReferenceStatus: p.nextEstimated.relativeTextEn,
        latestEvent: p.latestEvent,
      });

      const payload =
        providerArg === 'codex' || providerArg === 'claude' || providerArg === 'grok' || providerArg === 'google'
          ? {
              status: radar.status,
              updatedAtBeijing: radar.updatedAtBeijing,
              provider: summaryFor((radar as any)[providerArg]),
              source: `https://www.tsalon.tech/whenreset/${providerArg}/`,
            }
          : {
              status: radar.status,
              updatedAtBeijing: radar.updatedAtBeijing,
              providers: {
                codex: summaryFor(radar.codex),
                claude: summaryFor(radar.claude),
                grok: summaryFor(radar.grok),
                google: {
                  ...summaryFor(radar.google),
                  dailySchedule: radar.google.dailySchedule,
                },
              },
              source: 'https://www.tsalon.tech/whenreset/',
            };

      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${toolName}` } }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unsupported method: ${method}` } }),
    { status: 400, headers: CORS_HEADERS }
  );
};
