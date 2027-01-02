import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://www.tsalon.tech';
const TOKEN = process.env.BAIDU_TOKEN || 'tkYrFQnL7fxarwKB';
const BAIDU_API = `http://data.zz.baidu.com/urls?site=${SITE}&token=${TOKEN}`;
const STATE_PATH = new URL('./baidu-submitted.json', import.meta.url);

export function extractLocs(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1].replaceAll('&amp;', '&'));
}

export function loadLocalSitemapUrls() {
  const localPaths = [
    new URL('../dist/client/sitemap-0.xml', import.meta.url),
    new URL('../../../.vercel/output/static/sitemap-0.xml', import.meta.url),
  ];
  for (const path of localPaths) {
    if (existsSync(path)) {
      const xml = readFileSync(path, 'utf8');
      return extractLocs(xml);
    }
  }
  return [];
}

export async function fetchLiveSitemapUrls() {
  const res = await fetch(`${SITE}/sitemap-0.xml`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Failed to fetch sitemap: HTTP ${res.status}`);
  const xml = await res.text();
  return extractLocs(xml);
}

export async function getPublishedUrls() {
  const local = loadLocalSitemapUrls();
  if (local.length > 0) return local;
  return fetchLiveSitemapUrls();
}

const PRIORITY_ORDER = [
  // Wave 3 (2027-01-02): Model Deprecation & Migration Radar (non-WhenReset pillar)
  'https://www.tsalon.tech/models/deprecations/',
  'https://www.tsalon.tech/models/migrate/openai-gpt-4o-and-gpt-4-1/',
  'https://www.tsalon.tech/models/migrate/qwen3-5-plus-dashscope/',
  'https://www.tsalon.tech/models/migrate/claude-opus-4-5/',
  'https://www.tsalon.tech/models/migrate/dashscope-deepseek-r1-distill-and-third-party/',
  'https://www.tsalon.tech/models/migrate/gemini-3-6-and-3-7-flash/',
  'https://www.tsalon.tech/models/migrate/openai-tts-1-and-gpt-4o-mini-tts/',
  // Round 1 48-hour new-release zero-competition engineering cards (2026-12-26)
  'https://www.tsalon.tech/compare/claude-opus-5-6-vs-gpt-6-3-astra/',
  'https://www.tsalon.tech/articles/qwen4-35b-a3b-gguf-vram-engram-guide/',
  // Wave 2 high-ROI growth pages (2026-12-25) & active 3-city Hackathon (Jan 2027)
  'https://www.tsalon.tech/calculator/team-budget/',
  'https://www.tsalon.tech/reports/ai-subscription-index/',
  'https://www.tsalon.tech/whenreset/alerts/',
  'https://www.tsalon.tech/whenreset/timezone/',
  'https://www.tsalon.tech/whenreset/claude-weekly-pacing/',
  'https://www.tsalon.tech/whenreset/antigravity/',
  'https://www.tsalon.tech/whenreset/copilot/',
  'https://www.tsalon.tech/whenreset/kimi/',
  'https://www.tsalon.tech/whenreset/windsurf/',
  'https://www.tsalon.tech/whenreset/deepseek/',
  'https://www.tsalon.tech/events/ai-memory-hackathon-shanghai/',
  'https://www.tsalon.tech/events/ai-memory-hackathon-beijing/',
  'https://www.tsalon.tech/events/ai-memory-hackathon-shenzhen/',
  'https://www.tsalon.tech/compare/antigravity-vs-codex/',
  'https://www.tsalon.tech/compare/claude-code-vs-codex/',
  'https://www.tsalon.tech/compare/cursor-vs-antigravity/',
  'https://www.tsalon.tech/compare/memos-vs-mem0/',
  'https://www.tsalon.tech/compare/mem0-vs-zep/',
  'https://www.tsalon.tech/compare/mem0-vs-zep-vs-letta-personal-ai/',
  'https://www.tsalon.tech/compare/grok-vs-claude-vs-codex-resets/',
  'https://www.tsalon.tech/errors/antigravity-429-third-party-quota-reached/',
  'https://www.tsalon.tech/errors/grok-image-imagine-video-quota-reset/',
  'https://www.tsalon.tech/errors/claude-on-pace-hit-weekly-limit-early/',
  'https://www.tsalon.tech/errors/models-still-locked-after-quota-reset/',
  'https://www.tsalon.tech/errors/claude-5-hour-limit-gone-fast-drain/',
  'https://www.tsalon.tech/errors/prompt-cache-expired-higher-cost-expected/',
  'https://www.tsalon.tech/errors/github-copilot-ai-credits-reset-limit/',
  'https://www.tsalon.tech/errors/claude-weekly-limit-api-fallback-reset-card/',
  'https://www.tsalon.tech/errors/gemini-ai-studio-free-tier-rpd-reset-time/',
  'https://www.tsalon.tech/errors/codex-global-reset-history-tibo-tracker/',
  'https://www.tsalon.tech/errors/chatgpt-codex-cloud-sandbox-timeout-cpu-limits/',
  'https://www.tsalon.tech/errors/codex-reset-card-not-received-ip-change-myth/',
  'https://www.tsalon.tech/articles/scada-mes-erp-unified-ingestion-industrial-security/',
  'https://www.tsalon.tech/articles/doubao-work-vs-raccoon-ppt-evaluation/',
  'https://www.tsalon.tech/compare/',
  'https://www.tsalon.tech/whenreset/quotas/',
  'https://www.tsalon.tech/templates/',
  'https://www.tsalon.tech/compare/claude-code-vs-codex-vs-cursor-vs-antigravity/',
  'https://www.tsalon.tech/compare/claude-pro-vs-claude-max-vs-api/',
  'https://www.tsalon.tech/compare/chatgpt-plus-vs-pro-for-codex/',
  'https://www.tsalon.tech/compare/sonnet-vs-codex-vs-deepseek-vs-gemini-coding-cost/',
  'https://www.tsalon.tech/compare/cursor-500-fast-requests-vs-claude-5-hour-window/',
  'https://www.tsalon.tech/calculator/',
  'https://www.tsalon.tech/reports/',
  'https://www.tsalon.tech/errors/',
  'https://www.tsalon.tech/errors/claude-5-hour-limit-reached/',
  'https://www.tsalon.tech/errors/claude-weekly-limit-exhausted/',
  'https://www.tsalon.tech/errors/codex-usage-limit-and-reset-card/',
  'https://www.tsalon.tech/errors/prompt-cache-miss-high-cost/',
  'https://www.tsalon.tech/errors/cursor-fast-requests-exhausted/',
  'https://www.tsalon.tech/errors/grok-supergrok-rate-limit/',
  'https://www.tsalon.tech/errors/claude-code-context-window-full/',
  'https://www.tsalon.tech/errors/openai-codex-sandbox-limit/',
  'https://www.tsalon.tech/errors/gemini-cli-quota-exceeded-429/',
  'https://www.tsalon.tech/whenreset/claude/',
  'https://www.tsalon.tech/whenreset/codex/',
  'https://www.tsalon.tech/whenreset/grok/',
  'https://www.tsalon.tech/whenreset/google/',
  'https://www.tsalon.tech/whenreset/claude-5-hour-calculator/',
  'https://www.tsalon.tech/whenreset/cursor-fast-requests/',
  'https://www.tsalon.tech/articles/prompt-caching-cost-and-quota-guide/',
  'https://www.tsalon.tech/articles/long-horizon-agent-refactoring-within-5-hour-limit/',
  'https://www.tsalon.tech/articles/tsalon-astro-geo-and-tokenrank-architecture/',
  'https://www.tsalon.tech/topics/mobile/',
  'https://www.tsalon.tech/topics/frontend/',
  'https://www.tsalon.tech/topics/open-source/',
  'https://www.tsalon.tech/topics/career/',
  'https://www.tsalon.tech/topics/t-chat/',
  'https://www.tsalon.tech/articles/memos-async-write-task-id-verification/',
  'https://www.tsalon.tech/articles/tencent-databricks-memory-enterprise-rag/',
  'https://www.tsalon.tech/articles/github-octoverse-agent-pr-code-review/',
  'https://www.tsalon.tech/articles/ai-agent-network-attacks-execution-environment-security/',
  'https://www.tsalon.tech/articles/ai-models-diversity-application-scheduling-evaluation/',
  'https://www.tsalon.tech/articles/openai-agents-api-long-task-memory/',
  'https://www.tsalon.tech/articles/wardogs-wiki-verifiable-content-engineering/',
  'https://www.tsalon.tech/articles/agent-swarm-sqlite/',
  'https://www.tsalon.tech/articles/dreaming-ai-memory/',
  'https://www.tsalon.tech/articles/memory-poisoning/',
  'https://www.tsalon.tech/articles/nvidia-cosmos-edge/',
  'https://www.tsalon.tech/articles/hf-ai-hack/',
  'https://www.tsalon.tech/articles/ai-demo-to-production-recap/',
  'https://www.tsalon.tech/about/',
  'https://www.tsalon.tech/tools/',
  'https://www.tsalon.tech/submit/',
  'https://www.tsalon.tech/mcp/',
  'https://www.tsalon.tech/recordings/',
  'https://www.tsalon.tech/topics/ai/',
  'https://www.tsalon.tech/topics/agent/',
  'https://www.tsalon.tech/topics/engineering/',
  'https://www.tsalon.tech/topics/security/',
  'https://www.tsalon.tech/tokenrank/methodology/',
  'https://www.tsalon.tech/tokenrank/connect/',
  'https://www.tsalon.tech/contact/',
];

export function prioritizeUrls(urls) {
  const priorityMap = new Map(PRIORITY_ORDER.map((u, idx) => [u, idx]));
  return [...urls].sort((a, b) => {
    const pa = priorityMap.has(a) ? priorityMap.get(a) : 9999;
    const pb = priorityMap.has(b) ? priorityMap.get(b) : 9999;
    if (pa !== pb) return pa - pb;

    const aEn = a.includes('/en/');
    const bEn = b.includes('/en/');
    if (aEn !== bEn) return aEn ? 1 : -1;

    return a.localeCompare(b);
  });
}

function loadState() {
  if (existsSync(STATE_PATH)) {
    try {
      return JSON.parse(readFileSync(STATE_PATH, 'utf8'));
    } catch {
      // ignore
    }
  }
  return { submitted: [], history: [] };
}

function saveState(state) {
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

export async function submitBatch(urls) {
  const body = urls.join('\n');
  const res = await fetch(BAIDU_API, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body,
    signal: AbortSignal.timeout(15000),
  });
  return res.json();
}

async function main() {
  const allUrls = await getPublishedUrls();
  const state = loadState();
  const submittedSet = new Set(state.submitted || []);

  const unsubmitted = prioritizeUrls(allUrls.filter((u) => !submittedSet.has(u)));
  console.log(`Total site URLs: ${allUrls.length} | Already submitted: ${submittedSet.size} | Remaining: ${unsubmitted.length}`);

  if (unsubmitted.length === 0) {
    console.log('All site URLs have already been submitted to Baidu!');
    return;
  }

  // Step 1: Probe with the first unsubmitted URL to check today's remaining quota
  const firstUrl = unsubmitted[0];
  console.log(`Probing Baidu API quota with: ${firstUrl}`);
  const firstRes = await submitBatch([firstUrl]);
  console.log('Probe response:', JSON.stringify(firstRes));

  if (firstRes.error) {
    console.log(`Cannot submit right now: ${firstRes.message} (code ${firstRes.error})`);
    return;
  }

  if (!firstRes.success || firstRes.success <= 0) {
    console.log(`No URLs were accepted by Baidu (quota may be 0 for today). Response: ${JSON.stringify(firstRes)}`);
    return;
  }

  const newlySubmitted = [firstUrl];
  let remain = typeof firstRes.remain === 'number' ? firstRes.remain : 0;

  // Step 2: If there is remaining quota today, submit the next `remain` URLs
  if (remain > 0 && unsubmitted.length > 1) {
    const nextBatch = unsubmitted.slice(1, 1 + Math.min(remain, 2000));
    console.log(`Remaining daily quota is ${remain}. Submitting next ${nextBatch.length} URLs...`);
    const batchRes = await submitBatch(nextBatch);
    console.log('Batch response:', JSON.stringify(batchRes));

    if (!batchRes.error && batchRes.success > 0) {
      newlySubmitted.push(...nextBatch.slice(0, batchRes.success));
      remain = batchRes.remain ?? 0;
    }
  }

  // Update state
  for (const u of newlySubmitted) {
    submittedSet.add(u);
  }
  state.submitted = [...submittedSet];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
  state.history = state.history || [];
  state.history.push({
    date: today,
    count: newlySubmitted.length,
    remainAfter: remain,
    urls: newlySubmitted,
  });
  saveState(state);

  console.log(`\nSuccessfully submitted ${newlySubmitted.length} URLs today (${today}).`);
  console.log(`Remaining quota today: ${remain}`);
  console.log(`Total progress: ${state.submitted.length} / ${allUrls.length} URLs submitted.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Baidu submission failed:', err);
    process.exitCode = 1;
  });
}
