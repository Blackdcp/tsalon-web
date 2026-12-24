import type { APIRoute } from 'astro';
import { registrationStatus } from '../../lib/event-display';
import { getCollection } from 'astro:content';

const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const GET: APIRoute = async ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const articles = (await getCollection('articlesEn', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
  );
  const openEvents = await getCollection('eventsEn', ({ data }) => !data.draft && registrationStatus(data) === 'open');
  const feedEntries = [
    ...openEvents.map((entry) => ({
      title: `Open now | ${entry.data.title}`,
      summary: `${entry.data.summary}${entry.data.registration.url ? ` Registration: ${entry.data.registration.url}` : ''}`,
      date: entry.data.updatedAt ?? new Date('2026-12-24T00:00:00Z'),
      topics: entry.data.topics,
      url: `${origin}/en/events/${entry.id}/`,
    })),
    ...articles.map((entry) => ({
      title: entry.data.title,
      summary: entry.data.summary,
      date: entry.data.publishedAt,
      topics: entry.data.topics,
      url: `${origin}/en/articles/${entry.id}/`,
    })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());

  const items = feedEntries
    .map((entry) => {
      const url = entry.url;
      return [
        '    <item>',
        `      <title>${escapeXml(entry.title)}</title>`,
        `      <link>${url}</link>`,
        `      <guid isPermaLink="true">${url}</guid>`,
        `      <pubDate>${entry.date.toUTCString()}</pubDate>`,
        `      <description>${escapeXml(entry.summary)}</description>`,
        `      <category>${escapeXml(entry.topics.join(', '))}</category>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>T Salon</title>',
    `    <link>${origin}/en/</link>`,
    `    <atom:link href="${origin}/en/rss.xml" rel="self" type="application/rss+xml" />`,
    '    <description>T Salon is an online and offline technology community for developers, publishing event recaps, guest interviews, and technology observations about the Apple developer ecosystem, AI, and software engineering.</description>',
    '    <language>en</language>',
    '    <managingEditor>editorial@tsalon.tech (T Salon Editorial Team)</managingEditor>',
    `    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>`,
    items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'X-Robots-Tag': 'noindex, follow',
    },
  });
};
