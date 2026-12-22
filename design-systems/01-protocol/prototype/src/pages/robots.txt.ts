import type { APIRoute } from 'astro';

const AI_CRAWLERS = [
  'Baiduspider',
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-User',
  'Claude-SearchBot',
  'PerplexityBot',
  'DeepSeekBot',
  'Google-Extended',
  'Applebot-Extended',
  'DuckAssistBot',
  'Meta-ExternalAgent',
  'CCBot',
  'Amazonbot',
  'Bytespider',
];

export const GET: APIRoute = ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const lines = [
    '# T Salon — robots.txt',
    '# Search engines and AI retrieval crawlers are welcome.',
    '',
    'User-agent: *',
    'Allow: /',
    'Allow: /api/reset/',
    'Disallow: /api/',
    '',
    ...AI_CRAWLERS.map((bot) => `User-agent: ${bot}\nAllow: /\nAllow: /api/reset/\nDisallow: /api/\n`),
    'Sitemap: ' + origin + '/sitemap-index.xml',
    'Sitemap: ' + origin + '/tools-sitemap.xml',
    '',
    '# Machine-readable content for developer tools & agents',
    '# ' + origin + '/llms.txt',
    '# ' + origin + '/llms-full.txt',
    '# ' + origin + '/en/llms.txt',
    '# ' + origin + '/en/llms-full.txt',
    '# ' + origin + '/tools/catalog.json',
    '',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
