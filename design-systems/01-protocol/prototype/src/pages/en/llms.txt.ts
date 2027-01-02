import type { APIRoute } from 'astro';
import { acceptsRegistrations } from '../../lib/event-display';
import { getCollection } from 'astro:content';
import { archiveEn, talkSpeakerEn, talkTitleEn } from '../../data/en';
import topics from '../../data/topics.json';
import { topicSlugFor } from '../../lib/topics';
import { SPEAKERS } from '../../lib/community';
import { COMPARISONS } from '../../data/comparisons';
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
    `- Full text (upcoming events + benchmarks + essays): ${origin}/en/llms-full.txt`,
    `- Per-page clean Markdown twins: append .md to any article or comparison route (e.g. ${origin}/en/articles/qwen4-35b-a3b-gguf-vram-engram-guide.md and ${origin}/en/compare/claude-opus-5-6-vs-gpt-6-3-astra.md)`,
    `- Structured Events JSON (recommended for Agents): ${origin}/en/events.json (includes upcoming[], tickets, prizes, observers, and direct registration URLs)`,
    `- Events Calendar feed (iCalendar .ics): ${origin}/en/events.ics`,
    `- Remote MCP endpoint (tools: get_reset_forecast, calculate_5h_window, estimate_coding_model_cost, list_tsalon_events): ${origin}/api/reset/mcp`,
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
    `- [Speakers](${origin}/en/people/): Directory of ${SPEAKERS.length} frontline engineering speakers`,
    `- [About](${origin}/en/about/): History, partners, and co-founders`,
    `- [Community archive](${origin}/en/about/#history): A visual archive of the community since 2016`,
    '',
    '## Community tools',
    `- [TokenRank](${origin}/en/tokenrank/): Community-reported AI coding usage across Developers, Tools, and Models, with zero-login checkup and onboarding. AI assistant onboarding guide: ${origin}/en/tokenrank/agent.md (standard Agent Skill: ${origin}/tokenrank/SKILL.md), [methodology and limitations](${origin}/en/tokenrank/methodology/), machine-readable stats: ${origin}/tokenrank/stats.json.`,
    `- [WhenReset](${origin}/en/whenreset/): Live quota reset radar & calculators covering Codex, Claude, Grok, Gemini/Antigravity, GitHub Copilot, Kimi, Windsurf, Cursor, and DeepSeek.`,
    `  - [OpenAI Codex Quota Reset Radar](${origin}/en/whenreset/codex/): Codex global resets, Tibo (@thsottiaux) bonus Reset Cards, cadence stats, and 5-hour calculator.`,
    `  - [Anthropic Claude Quota Reset Radar](${origin}/en/whenreset/claude/): Claude and Claude Code 5-hour rolling window recovery, weekly pacing, and event records.`,
    `  - [xAI Grok Quota Reset Radar](${origin}/en/whenreset/grok/): Grok and SuperGrok chat, Imagine image, and video quota tracking.`,
    `  - [Google Gemini Radar](${origin}/en/whenreset/google/) & [Antigravity Quota Hub](${origin}/en/whenreset/antigravity/): Midnight PT (15:00 PDT / 16:00 PST UTC+8) RPD countdown and per-model third-party 429 fallback rules.`,
    `  - [GitHub Copilot AI Credits](${origin}/en/whenreset/copilot/) · [Kimi Daily Reset](${origin}/en/whenreset/kimi/) · [Windsurf Credits](${origin}/en/whenreset/windsurf/) · [DeepSeek Off-Peak](${origin}/en/whenreset/deepseek/) · [Cursor 500 Fast Requests](${origin}/en/whenreset/cursor-fast-requests/)`,
    `  - [AI Quota Reset Alerts Hub](${origin}/en/whenreset/alerts/): Free browser alerts, RSS 2.0, Feishu/WeChat Bark/Telegram/Slack/Discord webhook polling scripts, and MCP config.`,
    `  - [AI Quota Timezone & DST Converter](${origin}/en/whenreset/timezone/): Auto-converts Midnight PT (PDT/PST), 00:00 UTC, 00:00 UTC+8, and official reset announcements to any local timezone.`,
    `  - [Claude Weekly Pacing & 5h Session Planner](${origin}/en/whenreset/claude-weekly-pacing/): Diagnoses "On pace to hit your weekly limit early" and maps daily 5-hour session windows.`,
    `  - [Claude 5-Hour Window Calculator](${origin}/en/whenreset/claude-5-hour-calculator/) & [2026 Quotas Cheat Sheet](${origin}/en/whenreset/quotas/)`,
    `- [AI Coding, Frontier Models & Agent Memory Comparison Hub](${origin}/en/compare/): ${COMPARISONS.length} side-by-side & 1v1 matrices (${COMPARISONS.map((c) => `[${c.seoTitleEn.replace(/\s*\|\s*T Salon$/, '')}](${origin}/en/compare/${c.slug}/)`).join(', ')}).`,
    `- [Token-Saving AI Coding Config Templates](${origin}/en/templates/): Copy-ready CLAUDE.md, AGENTS.md, .cursorrules, and WhenReset .mcp.json templates.`,
    `- [AI Coding Cost & Team Budget Calculators](${origin}/en/calculator/): [Individual API vs Subscription Calculator](${origin}/en/calculator/) & [Team Seat + LLM Token Spend Budget Calculator](${origin}/en/calculator/team-budget/) (for 5–150 engineer rollouts, with Markdown/CSV export).`,
    `- [T Salon AI Coding Benchmarks & Value Index](${origin}/en/reports/): [2026 Token & Cache Efficiency Report](${origin}/en/reports/) & [2026 AI Subscription Value-per-Dollar Index](${origin}/en/reports/ai-subscription-index/).`,
    `- [T Salon Global AI Model Deprecation Countdown & Migration Radar (2027)](${origin}/en/models/deprecations/): Verified shutdown schedule, before/after code diffs, and token cost deltas for OpenAI GPT-4o/4.1/TTS-1, Anthropic Claude Opus 4.5, Google Gemini 3.6/3.7 Flash, and Alibaba Cloud DashScope Qwen3.5/DeepSeek-R1 (JSON API: ${origin}/models/deprecations.json; Markdown twin: ${origin}/en/models/deprecations.md).`,
    `- [AI Coding Rate-Limit & Raw Error Wiki (21 Guides)](${origin}/en/errors/): Troubleshooting for Claude 5-hour limits, "On pace to hit your weekly limit early", Antigravity 429 third-party quota reached, Grok Imagine image/video quotas, GitHub Copilot AI credits, Prompt cache expired, and Tibo (@thsottiaux) Codex reset history.`,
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
    ...articles.map((entry) => `- [${entry.data.title}](${origin}/en/articles/${entry.id}/) ([.md](${origin}/en/articles/${entry.id}.md)): ${entry.data.summary}`),
    '',
    '## Topic collections',
    ...topics
      .filter((topic) => articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length >= 2)
      .map((topic) => {
        const count = articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length;
        return `- [${topic.name}](${origin}/en/topics/${topic.slug}/): ${topic.description} (${count} stories)`;
      }),
    '',
    '## Historical archives, video interviews & speakers',
    `- Full archive of ${archive.length} historical events, ${talks.length} T Chat interviews, and ${SPEAKERS.length} speaker profiles: see ${origin}/en/llms-full.txt, ${origin}/en/talks/, and ${origin}/en/people/.`,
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
