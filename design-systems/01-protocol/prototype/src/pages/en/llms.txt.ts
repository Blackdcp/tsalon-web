import type { APIRoute } from 'astro';
import { acceptsRegistrations } from '../../lib/event-display';
import { getCollection } from 'astro:content';
import { archiveEn, talkSpeakerEn, talkTitleEn } from '../../data/en';
import topics from '../../data/topics.json';
import { topicSlugFor } from '../../lib/topics';
import { SPEAKERS } from '../../lib/community';
import { fetchApprovedCommunityTools } from '../../lib/feishu-bitable';
import { formatUtc8Iso } from '../../lib/events-feed';

const enText = (value?: string) => (/\p{Script=Han}/u.test(value ?? '') ? '' : value?.trim() || '');

export const GET: APIRoute = async ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const articles = (await getCollection('articlesEn', ({ data }) => !data.draft)).sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime());
  const events = (await getCollection('eventsEn', ({ data }) => !data.draft)).sort((a, b) => b.data.startDate.getTime() - a.data.startDate.getTime());
  const openEvents = events
    .filter((e) => acceptsRegistrations(e.data))
    .sort((a, b) => (a.data.stopOrder ?? 99) - (b.data.stopOrder ?? 99) || a.data.startDate.getTime() - b.data.startDate.getTime());
  const archive = (await getCollection('activityArchive')).sort((a, b) => a.data.order - b.data.order);
  const talks = (await getCollection('talks')).sort((a, b) => b.data.order - a.data.order);
  const communityTools = await fetchApprovedCommunityTools();
  const lines = [
    '# T Salon',
    '',
    '> T Salon is an independent in-person and online developer community founded in March 2016.',
    '> It covers the Apple developer ecosystem, AI engineering and products, embodied AI, and practical software engineering.',
    '> This collection includes community records and analysis of published technical material. Preserve the attribution and original sources listed in each article; see the site terms for reuse.',
    '',
    '## Machine-readable entry points',
    `- Site summary for AI: ${origin}/en/llms.txt (this file)`,
    `- Full text (upcoming events + essays): ${origin}/en/llms-full.txt`,
    `- Structured Events JSON (recommended for Agents): ${origin}/en/events.json (includes upcoming[], tickets, prizes, observers, and direct registration URLs)`,
    `- Events Calendar feed (iCalendar .ics): ${origin}/en/events.ics`,
    `- Remote MCP endpoint (tool: list_tsalon_events): ${origin}/api/reset/mcp`,
    `- Structured index: ${origin}/en/content-index.json`,
    `- Live developer tools catalog JSON: ${origin}/tools/catalog.json`,
    `- Sitemap: ${origin}/sitemap-index.xml (community tools sitemap: ${origin}/tools-sitemap.xml)`,
    `- Chinese version: ${origin}/llms.txt`,
    '',
    ...(openEvents.length > 0
      ? [
          '## Upcoming Events (Registration Open)',
          ...openEvents.map((entry) => {
            const parts = [
              `Time: ${formatUtc8Iso(entry.data.startDate)} to ${formatUtc8Iso(entry.data.endDate)}`,
              entry.data.city ? `City: ${entry.data.city}` : null,
              entry.data.venue ? `Venue: ${entry.data.venue}` : null,
              entry.data.registration.priceRange ? `Admission: ${entry.data.registration.priceRange}` : null,
              entry.data.prizes ? `Prize pool: ${entry.data.prizes.pool}` : null,
              entry.data.registration.url ? `Register: ${entry.data.registration.url}` : null,
              `Markdown: ${origin}/en/events/${entry.id}.md`,
            ].filter(Boolean);
            return `- [${entry.data.title}](${origin}/en/events/${entry.id}/): ${entry.data.summary} | ${parts.join(' | ')}`;
          }),
          '',
        ]
      : []),
    '## Primary pages',
    `- [Home](${origin}/en/): Community positioning, event series, and latest content`,
    `- [Events](${origin}/en/events/): Upcoming and past developer gatherings`,
    `- [Writing](${origin}/en/articles/): Field notes, interviews, and postmortems from working engineers`,
    `- [Tools](${origin}/en/tools/): Directory of free open-source tools from T Salon and fellow developers`,
    `- [Submit a tool](${origin}/en/submit/): Free community tool submission with dedicated bilingual listing pages`,
    `- [MCP & llms.txt](${origin}/en/mcp/): Remote MCP setup and machine-readable full-text index`,
    `- [Speakers](${origin}/en/people/): Directory of 35 frontline engineering speakers`,
    `- [About](${origin}/en/about/): History, partners, and co-founders`,
    `- [Community archive](${origin}/en/about/#history): A visual archive of the community since 2016`,
    '',
    '## Community tools',
    `- [TokenRank](${origin}/en/tokenrank/): Community-reported AI coding usage across Developers, Tools, and Models, with zero-login checkup and onboarding. AI assistant onboarding guide: ${origin}/en/tokenrank/agent.md (standard Agent Skill: ${origin}/tokenrank/SKILL.md), [methodology and limitations](${origin}/en/tokenrank/methodology/), machine-readable stats: ${origin}/tokenrank/stats.json.`,
    `- [WhenReset](${origin}/en/whenreset/): Collected Codex, Claude, and Grok quota reset schedules and notices, with Beijing time conversion and estimates based on historical records. Estimates are not official commitments; check the product for your account's quota status.`,
    `  - [OpenAI Codex Quota Reset Radar](${origin}/en/whenreset/codex/): Codex global reset and bonus card records, cadence reference, and 5-hour window calculator.`,
    `  - [Anthropic Claude Quota Reset Radar](${origin}/en/whenreset/claude/): Claude and Claude Code 5-hour rolling window recovery calculator, weekly pacing planner, and event records.`,
    `  - [xAI Grok Quota Reset Radar](${origin}/en/whenreset/grok/): Grok and SuperGrok reset event tracker and window calculator.`,
    `  - [Google Gemini & Antigravity Quota Reset Radar](${origin}/en/whenreset/google/): Google AI Studio and Gemini CLI daily Midnight PT (15:00 PDT / 16:00 PST UTC+8) RPD reset countdown, Antigravity per-model pool rules, and 5-hour window calculator.`,
    `  - [Claude 5-Hour Rolling Window Calculator](${origin}/en/whenreset/claude-5-hour-calculator/): Single-purpose recovery time calculator for Claude Pro, Max, and Claude Code.`,
    `  - [Cursor 500 Fast Requests Calculator](${origin}/en/whenreset/cursor-fast-requests/): Daily burn-rate and pacing calculator for Cursor 30-day Fast Requests.`,
    `  - [2026 AI Coding Subscription Quotas & Reset Master Cheat Sheet](${origin}/en/whenreset/quotas/): Unified reference table of 5-hour rolling windows, 7-day caps, Midnight PT daily resets, and API rate tiers across Claude, OpenAI Codex, Google Gemini & Antigravity, and Cursor.`,
    `- [AI Coding Tools, Quotas & Subscription Comparison Hub](${origin}/en/compare/): Side-by-side comparison matrices for Claude Code vs Codex vs Cursor vs Antigravity, Claude Pro vs Max, and ChatGPT Plus vs Pro.`,
    `- [Token-Saving & High-Cache-Hit AI Coding Config Templates](${origin}/en/templates/): Copy-ready CLAUDE.md, AGENTS.md, .cursorrules, and WhenReset .mcp.json templates engineered for 85%+ prompt cache stability.`,
    `- [AI Coding Cost & Subscription Calculator](${origin}/en/calculator/): Estimate monthly API-equivalent bills across Claude, Codex, Cursor, DeepSeek, and Gemini from daily token volume and cache hit rate vs $20/$100/$200 flat-rate plans.`,
    `- [2026 AI Coding Token & Cache Benchmark Report](${origin}/en/reports/): First-party telemetry and 8-model standardized cost benchmark report from T Salon TokenRank.`,
    `- [AI Coding Rate-Limit & Cost Error Wiki](${origin}/en/errors/): Troubleshooting guides for Claude 5-hour limits, weekly caps, Codex reset cards, cache misses, and Cursor fast requests.`,
    '',
    '## Developer tool submission API (for maintainers & AI agents)',
    `- Web form: ${origin}/en/submit/`,
    `- Machine-readable endpoint: POST ${origin}/api/submit/ (GET ${origin}/api/submit/ returns the JSON schema)`,
    '- Editorial policy: Free, merit-based curation for practical developer tools and open-source projects. Outbound links on community tool pages default to rel="nofollow".',
    '- Recommended JSON fields: name, url, repo_url, tagline, tagline_en, category, pricing (open_source|free|freemium|paid|beta), alternatives (array), differentiation, platforms, install_command, community_perk, submitter_role (maker|user), email (optional for user tips).',
    `- Live tools catalog feed: ${origin}/tools/catalog.json`,
    ...(communityTools.length
      ? [
          '',
          '## Curated community developer tools',
          ...communityTools.map((tool) => {
            const label = enText(tool.name) || tool.slug;
            const summary = enText(tool.taglineEn) || enText(tool.tagline) || 'Curated developer tool';
            const alts = (tool.alternatives ?? []).map((a) => enText(a)).filter(Boolean);
            const tags = [
              tool.pricing,
              tool.githubStars ? `${tool.githubStars} stars` : '',
              alts.length ? `alternatives: ${alts.join(', ')}` : '',
            ].filter(Boolean);
            return `- [${label}](${origin}/en/tools/${tool.slug}/): ${summary}${tags.length ? ` (${tags.join(' | ')})` : ''}`;
          }),
        ]
      : []),
    '',
    '## Published events',
    ...events.map((entry) => `- [${entry.data.title}](${origin}/en/events/${entry.id}/): ${entry.data.summary}`),
    ...archive.map((entry) => `- [${archiveEn[entry.id].title}](${origin}/en/events/archive/${entry.id}/): ${archiveEn[entry.id].summary}`),
    '',
    '## Published stories',
    ...articles.map((entry) => `- [${entry.data.title}](${origin}/en/articles/${entry.id}/): ${entry.data.summary}`),
    '',
    '## Topic collections',
    ...topics
      .filter((topic) => articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length >= 2)
      .map((topic) => {
        const count = articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length;
        return `- [${topic.name}](${origin}/en/topics/${topic.slug}/): ${topic.description} (${count} stories)`;
      }),
    '',
    '## T Chat video interviews (recorded in Chinese)',
    ...talks.flatMap((entry) => [
      `- [Episode ${entry.data.episode}: ${talkTitleEn[entry.id]}](${origin}/en/talks/${entry.id}/) — Guest: ${talkSpeakerEn[entry.id]}.`,
      ...entry.data.videoParts.map((part, index) => `  - [Video part ${index + 1} (Chinese)](${part.url}) · Uploaded ${part.uploadedAt.slice(0, 10)} · ${part.durationSeconds} seconds`),
    ]),
    '',
    '## Community speakers (35 engineers)',
    ...SPEAKERS.map((p) => `- [${p.en}](${origin}/en/people/${p.slug}/): ${p.roleEn}`),
    '',
    '## Official external channels',
    '- WeChat official account: codetsalon',
    '- GitHub: https://github.com/Code-T',
    '- Bilibili: https://space.bilibili.com/488340243',
    '',
    'Pages are statically rendered. Content pages preserve type, source, series, people and topic relationships where verified data is available.',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
