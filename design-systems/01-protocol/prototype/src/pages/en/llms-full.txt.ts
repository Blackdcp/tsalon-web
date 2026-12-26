import type { APIRoute } from 'astro';
import { acceptsRegistrations } from '../../lib/event-display';
import { getCollection } from 'astro:content';
import { talkSpeakerEn, talkTitleEn } from '../../data/en';
import { renderEventMarkdown } from '../../lib/events-feed';
import { COMPARISONS } from '../../data/comparisons';
import { renderComparisonMarkdown } from '../../lib/geo-markdown';

const stripImages = (markdown: string) =>
  markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const isoDate = (value: Date) => value.toISOString().slice(0, 10);

export const GET: APIRoute = async ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const articles = (await getCollection('articlesEn', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
  );
  const openEvents = (await getCollection('eventsEn', ({ data }) => !data.draft && acceptsRegistrations(data))).sort(
    (a, b) => (a.data.stopOrder ?? 99) - (b.data.stopOrder ?? 99) || a.data.startDate.getTime() - b.data.startDate.getTime(),
  );
  const talks = (await getCollection('talks')).sort((a, b) => b.data.order - a.data.order);

  const lines: string[] = [
    '# T Salon — full content (llms-full.txt)',
    '',
    '> T Salon is an online and offline technology community founded by iOS developers in March 2016.',
    '> It covers the Apple developer ecosystem, AI technology and business, embodied intelligence, and broader software engineering practice.',
    '> This collection includes community records and analysis of published technical material. Preserve the attribution and original sources listed in each article; see the site terms for reuse.',
    '',
    `This file contains upcoming T Salon events, published articles, and an interview video directory. Structured events JSON: ${origin}/en/events.json. Summary: ${origin}/en/llms.txt.`,
    '',
    '---',
    '',
    ...(openEvents.length > 0
      ? [
          '## Upcoming Events (Registration Open)',
          '',
          ...openEvents.flatMap((ev) => [renderEventMarkdown(ev, 'en', origin).trim(), '', '---', '']),
        ]
      : []),
    '## Published articles',
    '',
  ];

  for (const entry of articles) {
    lines.push(
      `### ${entry.data.title}`,
      '',
      `- URL: ${origin}/en/articles/${entry.id}/`,
      `- Published: ${isoDate(entry.data.publishedAt)}`,
      `- Type: ${entry.data.type}`,
      `- Topics: ${entry.data.topics.join(', ')}`,
      `- Summary: ${entry.data.summary}`,
      '',
      ...(entry.data.tldr.length > 0
        ? ['- TL;DR:', ...entry.data.tldr.map((point) => `  - ${point}`), '']
        : []),
      stripImages(entry.body ?? ''),
      ...entry.data.citations.map((source) => `- Source: [${source.label}](${source.url})`),
      '',
      ...(entry.data.faq.length > 0
        ? [
            '### Frequently Asked Questions',
            ...entry.data.faq.flatMap((item) => [`**Q: ${item.question}**`, item.answer, '']),
            '',
          ]
        : []),
      '---',
      '',
    );
  }

  lines.push('## AI Coding & Frontier Model Comparisons', '');
  for (const cmp of [...COMPARISONS].reverse()) {
    lines.push(renderComparisonMarkdown(cmp, 'en', origin).trim(), '', '---', '');
  }

  lines.push('## T Chat video interviews (recorded in Chinese)', '');
  lines.push('Episode summaries from the T Chat interview series. Full content is available in the linked videos.', '');
  for (const talk of talks) {
    lines.push(
      `### Episode ${talk.data.episode}: ${talkTitleEn[talk.id]}`,
      '',
      `- URL: ${origin}/en/talks/${talk.id}/`,
      `- Guest: ${talkSpeakerEn[talk.id]}`,
      `- Video: ${talk.data.videoUrl}`,
      ...talk.data.videoParts.map((part, index) => `- [Video part ${index + 1} (Chinese)](${part.url}) · Uploaded ${part.uploadedAt.slice(0, 10)} · ${part.durationSeconds} seconds`),
      '',
      '---',
      '',
    );
  }

  lines.push(
    '## Community tools',
    '',
    `- TokenRank: ${origin}/en/tokenrank/ — AI coding usage reported by community contributors. Methodology and limitations: ${origin}/en/tokenrank/methodology/. Machine-readable stats: ${origin}/tokenrank/stats.json.`,
    `- WhenReset: ${origin}/en/whenreset/ — Collected Codex, Claude, Grok, and Google Gemini quota reset schedules, notices and time estimates; check the product for your account's quota status.`,
    `  - OpenAI Codex Quota Reset Radar: ${origin}/en/whenreset/codex/`,
    `  - Anthropic Claude Quota Reset Radar: ${origin}/en/whenreset/claude/`,
    `  - xAI Grok Quota Reset Radar: ${origin}/en/whenreset/grok/`,
    `  - Google Gemini & Antigravity Quota Reset Radar: ${origin}/en/whenreset/google/`,
    `  - 2026 AI Coding Subscription Quotas & Reset Cheat Sheet: ${origin}/en/whenreset/quotas/`,
    `- AI Coding Tools Comparison Hub: ${origin}/en/compare/`,
    `- AI Coding Cost & Subscription Calculator: ${origin}/en/calculator/`,
    `- AI Coding Token & Cache Benchmark Report: ${origin}/en/reports/`,
    `- Token-Saving Config Templates (CLAUDE.md / AGENTS.md / .cursorrules / MCP): ${origin}/en/templates/`,
    `- AI Coding Rate-Limit & Error Wiki: ${origin}/en/errors/`,
    `- Developer Tools Directory & Submissions: ${origin}/en/tools/ · ${origin}/en/submit/`,
    '',
  );

  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
