/**
 * Weekly automated staleness watcher for T Salon Model Deprecations Radar.
 * - Flags any entry marked `upcoming` whose `shutdownDate` has passed or is within 10 days.
 * - Probes official vendor deprecation pages & OpenRouter live models catalog for reachability.
 * - Writes a concise Markdown summary to GITHUB_STEP_SUMMARY (or stdout) and optional report file.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dataPath = resolve('src/data/model-deprecations.ts');
const src = readFileSync(dataPath, 'utf8');

const entryRegex = /slug:\s*'([^']+)'[\s\S]*?providerLabel:\s*'([^']+)'[\s\S]*?status:\s*'(upcoming|retired)'[\s\S]*?shutdownDate:\s*'(\d{4}-\d{2}-\d{2})'[\s\S]*?replacementId:\s*'([^']+)'/g;

const now = new Date();
const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
const todayIso = now.toISOString().slice(0, 10);

const overdue = [];
const imminent = [];
let total = 0;

for (const m of src.matchAll(entryRegex)) {
  total++;
  const [, slug, provider, status, shutdownDate, replacementId] = m;
  const [y, mo, d] = shutdownDate.split('-').map(Number);
  const days = Math.round((Date.UTC(y, mo - 1, d) - todayUtc) / 86400000);
  if (status === 'upcoming' && days < 0) {
    overdue.push({ slug, provider, shutdownDate, days, replacementId });
  } else if (status === 'upcoming' && days <= 10) {
    imminent.push({ slug, provider, shutdownDate, days, replacementId });
  }
}

const vendorDocs = [
  ['OpenAI Deprecations', 'https://platform.openai.com/docs/deprecations'],
  ['Anthropic Model Deprecations', 'https://platform.claude.ai/docs/en/about-claude/model-deprecations'],
  ['Google Gemini Deprecations', 'https://ai.google.dev/gemini-api/docs/deprecations'],
  ['Alibaba Cloud Model Studio', 'https://www.alibabacloud.com/help/en/model-studio/'],
  ['OpenRouter Models API', 'https://openrouter.ai/api/v1/models'],
];

const vendorChecks = [];
for (const [label, url] of vendorDocs) {
  try {
    const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'TSalon-Deprecation-Watcher/1.0' } });
    vendorChecks.push(`- ${label}: HTTP ${res.status}`);
  } catch (err) {
    vendorChecks.push(`- ${label}: ERROR (${err.message})`);
  }
}

const needsAttention = overdue.length > 0 || imminent.length > 0;
const report = [
  `# Weekly AI Model Deprecation Check (${todayIso})`,
  '',
  `- Tracked entries: **${total}**`,
  `- Overdue (need \`upcoming\` -> \`retired\` flip): **${overdue.length}**`,
  `- Imminent (<= 10 days left): **${imminent.length}**`,
  '',
  ...(overdue.length
    ? ['## Action Required: Flip Status to `retired`', ...overdue.map((x) => `- \`${x.slug}\` (${x.provider}, shutdown ${x.shutdownDate}, ${Math.abs(x.days)}d ago -> \`${x.replacementId}\`)`), '']
    : []),
  ...(imminent.length
    ? ['## Imminent Shutdowns (<= 10 Days)', ...imminent.map((x) => `- \`${x.slug}\` (${x.provider}, shutdown ${x.shutdownDate}, D-${x.days} -> \`${x.replacementId}\`)`), '']
    : []),
  '## Official Vendor Docs Reachability',
  ...vendorChecks,
  '',
].join('\n');

console.log(report);
if (process.env.DEPRECATION_REPORT_PATH) {
  writeFileSync(process.env.DEPRECATION_REPORT_PATH, report, 'utf8');
}
if (process.env.GITHUB_OUTPUT) {
  writeFileSync(process.env.GITHUB_OUTPUT, `needs_attention=${needsAttention}\n`, { flag: 'a' });
}
