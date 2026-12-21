import type { APIRoute } from 'astro';
import { fetchApprovedCommunityTools } from '../lib/feishu-bitable';

export const prerender = false;

const ORIGIN = 'https://www.tsalon.tech';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function buildUrlEntry(loc: string, zhUrl: string, enUrl: string, lastmod?: string): string {
  const modTag = lastmod ? `<lastmod>${escapeXml(lastmod)}</lastmod>` : '';
  return [
    '<url>',
    `<loc>${escapeXml(loc)}</loc>`,
    modTag,
    `<xhtml:link rel="alternate" hreflang="zh-Hans" href="${escapeXml(zhUrl)}"/>`,
    `<xhtml:link rel="alternate" hreflang="en" href="${escapeXml(enUrl)}"/>`,
    `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(zhUrl)}"/>`,
    '</url>',
  ].join('');
}

export const GET: APIRoute = async () => {
  const tools = await fetchApprovedCommunityTools();
  const entries: string[] = [
    buildUrlEntry(`${ORIGIN}/tools/`, `${ORIGIN}/tools/`, `${ORIGIN}/en/tools/`),
    buildUrlEntry(`${ORIGIN}/en/tools/`, `${ORIGIN}/tools/`, `${ORIGIN}/en/tools/`),
  ];

  for (const tool of tools) {
    const zhUrl = `${ORIGIN}/tools/${encodeURIComponent(tool.slug)}/`;
    const enUrl = `${ORIGIN}/en/tools/${encodeURIComponent(tool.slug)}/`;
    const lastmod = tool.publishedAt ? `${tool.publishedAt}T00:00:00.000Z` : undefined;
    entries.push(buildUrlEntry(zhUrl, zhUrl, enUrl, lastmod));
    entries.push(buildUrlEntry(enUrl, zhUrl, enUrl, lastmod));
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    '</urlset>',
  ].join('\n');

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
};
