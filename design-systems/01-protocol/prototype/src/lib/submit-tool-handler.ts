import type { APIRoute } from 'astro';
import {
  getFeishuBitableConfig,
  normalizePricingModel,
  normalizeStringList,
  slugifyTool,
  submitToolToFeishu,
} from './feishu-bitable.ts';
import { enrichToolSubmission, type SubmitterRole } from './tool-enrichment.ts';

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 6;
const bucket = new Map<string, number[]>();

const ALLOWED_CATEGORIES = new Set(['quota', 'models', 'agents', 'coding', 'opensource', 'other']);

export function normalizeCategory(raw?: string | null): string {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return '';
  if (ALLOWED_CATEGORIES.has(v)) return v;
  if (/(?:agent|mcp|workflow|automation|bot)/.test(v)) return 'agents';
  if (/(?:quota|cost|billing|token|usage|price)/.test(v)) return 'quota';
  if (/(?:model|eval|debug|error|benchmark|llm)/.test(v)) return 'models';
  if (/(?:open[-_\s]?source|oss|infra|framework|sdk|library)/.test(v)) return 'opensource';
  if (/(?:cod|dev|cli|ide|editor|productivity|terminal|git)/.test(v)) return 'coding';
  return 'other';
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  if (bucket.size > 500) {
    for (const [k, list] of bucket) {
      const fresh = list.filter((ts) => now - ts < RATE_WINDOW_MS);
      if (fresh.length === 0) bucket.delete(k);
      else bucket.set(k, fresh);
    }
  }
  const prev = (bucket.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX) {
    bucket.set(ip, prev);
    return true;
  }
  prev.push(now);
  bucket.set(ip, prev);
  return false;
}

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

const VALID_URL_RE = /^https?:\/\/.+\..+/;
const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getSubmitSchemaDoc() {
  return {
    name: 'T Salon Developer Tool Submission API',
    endpoint: 'POST https://www.tsalon.tech/api/submit/',
    legacy_alias: 'POST https://www.tsalon.tech/api/submit-tool/',
    editorial_policy: {
      free: true,
      curation: 'merit_based_editorial_review',
      outbound_links: 'All community tool links default to rel="nofollow". Editorial picks may be upgraded at T Salon editors discretion.',
      selection_criteria: [
        'Solves a concrete software engineering, AI coding, agent, or developer workflow problem',
        'Live, accessible product or active public code repository (no empty waitlist shells)',
        'Clear technical differentiation against existing alternatives',
      ],
    },
    schema: {
      required: ['name', 'url', 'tagline', 'category', 'differentiation (or alternatives)'],
      conditional: {
        email: 'Required when submitter_role is "maker" (default); optional when submitter_role is "user".',
      },
      recommended_for_agents: {
        tagline_en: 'Concise English one-line summary for the bilingual /en/tools/<slug>/ page',
        repo_url: 'Public GitHub or source repository URL (enables automatic Stars/License enrichment)',
        pricing: 'open_source | free | freemium | paid | beta',
        alternatives: ['Existing tool 1', 'Existing tool 2'],
        differentiation: 'Concrete technical advantage and ideal developer use case',
        platforms: ['CLI', 'MCP', 'Web', 'VS Code', 'macOS'],
        install_command: 'Copy-ready install command (e.g. npx ..., brew install ...)',
        mcp_endpoint: 'Optional Streamable HTTP / SSE MCP endpoint URL',
        community_perk: 'Optional invite code or perk for T Salon readers',
        submitter_role: 'maker | user',
      },
      categories: [...ALLOWED_CATEGORIES],
    },
    catalog_feed: 'https://www.tsalon.tech/tools/catalog.json',
    llms_txt: 'https://www.tsalon.tech/llms.txt',
  };
}

export const handleSubmitToolGet: APIRoute = async () => {
  return new Response(JSON.stringify(getSubmitSchemaDoc(), null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
};

export const handleSubmitToolPost: APIRoute = async ({ request, clientAddress }) => {
  let raw: Record<string, unknown>;
  try {
    const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    raw = contentType === 'application/x-www-form-urlencoded'
      ? Object.fromEntries(await request.formData())
      : (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: 'Invalid submission payload.' }, 400);
  }

  // Honeypot anti-spam trap: bots filling hidden "website" field receive silent 200.
  if (typeof raw.website === 'string' && raw.website.trim().length > 0) {
    return json({ ok: true, stored: 'filtered', slug: 'submitted' }, 200);
  }

  const locale = raw.locale === 'en' ? 'en' : 'zh';
  const msg = (zh: string, en: string) => (locale === 'en' ? en : zh);

  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    clientAddress ||
    'unknown';
  if (isRateLimited(ip)) {
    return json(
      { ok: false, error: msg('提交过于频繁，请几分钟后再试。', 'Too many submissions. Please wait a few minutes and try again.') },
      429,
    );
  }

  const rawRole = String(raw.submitter_role ?? raw.submitterRole ?? 'maker').trim().toLowerCase();
  const submitterRole: SubmitterRole = rawRole === 'user' ? 'user' : 'maker';

  const name = String(raw.name ?? '').trim().slice(0, 80);
  const url = String(raw.url ?? '').trim().slice(0, 2048);
  const repoUrl = String(raw.repo_url ?? raw.repoUrl ?? '').trim().slice(0, 2048);
  const taglineZh = String(raw.tagline_zh ?? raw.tagline ?? '').trim().slice(0, 200);
  const taglineEn = String(raw.tagline_en ?? raw.taglineEn ?? '').trim().slice(0, 200);
  const tagline = taglineZh || taglineEn;
  const category = normalizeCategory(String(raw.category ?? '').slice(0, 60));
  const pricing = normalizePricingModel(String(raw.pricing ?? raw.pricing_model ?? raw.pricingModel ?? ''));
  const alternatives = normalizeStringList(raw.alternatives, 8, 48);
  const differentiation = String(raw.differentiation ?? raw.why_good ?? raw.whyGood ?? '').trim().slice(0, 600);
  const platforms = normalizeStringList(raw.platforms, 8, 32);
  let installCommand = String(raw.install_command ?? raw.installCommand ?? '').trim().slice(0, 240);
  let mcpEndpoint = String(raw.mcp_endpoint ?? raw.mcpEndpoint ?? '').trim().slice(0, 512);
  // If user pasted an MCP endpoint URL into the single "Install command or MCP endpoint" field, route it cleanly.
  if (!mcpEndpoint && VALID_URL_RE.test(installCommand) && /mcp/i.test(installCommand)) {
    mcpEndpoint = installCommand;
    installCommand = '';
  }
  const communityPerk = String(raw.community_perk ?? raw.communityPerk ?? '').trim().slice(0, 300);
  const maker = String(raw.maker ?? raw.author ?? '').trim().slice(0, 80);
  const email = String(raw.email ?? '').trim().slice(0, 254);
  const notes = String(raw.notes ?? '').trim().slice(0, 1000);

  if (!name) return json({ ok: false, error: msg('请填写产品或工具名称。', 'Please enter the tool or project name.') }, 400);
  if (!VALID_URL_RE.test(url)) return json({ ok: false, error: msg('请填写以 https:// 开头的有效官网或仓库链接。', 'Please enter a valid URL starting with https://.') }, 400);
  if (repoUrl && !VALID_URL_RE.test(repoUrl)) {
    return json({ ok: false, error: msg('开源仓库链接格式无效，请以 https:// 开头。', 'Repository URL must start with https://.') }, 400);
  }
  if (mcpEndpoint && !VALID_URL_RE.test(mcpEndpoint)) {
    return json({ ok: false, error: msg('MCP 端点链接格式无效，请以 https:// 开头。', 'MCP endpoint URL must start with https://.') }, 400);
  }
  if (!tagline) return json({ ok: false, error: msg('请填写一句话介绍。', 'Please add a one-line description.') }, 400);
  if (!category) return json({ ok: false, error: msg('请选择一个工具分类。', 'Please select a category.') }, 400);

  if (submitterRole === 'maker') {
    if (!VALID_EMAIL_RE.test(email)) {
      return json({ ok: false, error: msg('开发者自荐请填写有效的联系邮箱。', 'Please enter a valid contact email for maker submissions.') }, 400);
    }
  } else if (email && !VALID_EMAIL_RE.test(email)) {
    return json({ ok: false, error: msg('联系邮箱格式不正确。', 'Please enter a valid contact email or leave it blank.') }, 400);
  }

  // Quality gate for low-effort bot dumps: require concrete differentiation, alternatives, repo, or notes.
  if (!differentiation && alternatives.length === 0 && !notes && !repoUrl) {
    return json(
      {
        ok: false,
        code: 'MISSING_DIFFERENTIATION',
        error: msg(
          '请补充「核心差异 / 替代方案」或开源仓库链接，帮助我们快速判断工具的独特价值。',
          'Please provide concrete differentiation, alternatives replaced, or a public repository URL so editors can evaluate the tool.',
        ),
        hint: 'Include `differentiation` and/or `alternatives` (array of tools replaced) plus optional `tagline_en`, `pricing`, and `repo_url`.',
      },
      422,
    );
  }

  if (!getFeishuBitableConfig()) {
    return json(
      {
        ok: false,
        fallback: 'mailto',
        slug: slugifyTool(name),
        error: msg('飞书多维表格环境变量尚未配置，正在切换为邮件提交。', 'Feishu Bitable is not configured yet; falling back to email.'),
      },
      503,
    );
  }

  // Zero-cost, fail-open signal enrichment (2.5s budget): GitHub stars/license + homepage liveness/llms.txt.
  let enrichment = null;
  try {
    enrichment = await enrichToolSubmission({
      name,
      url,
      repoUrl: repoUrl || undefined,
      tagline,
      taglineEn: taglineEn || undefined,
      pricing,
      differentiation: differentiation || undefined,
      alternatives,
      platforms,
      installCommand: installCommand || undefined,
      communityPerk: communityPerk || undefined,
      submitterRole,
      notes: notes || undefined,
    });
  } catch {
    enrichment = null;
  }

  try {
    const result = await submitToolToFeishu({
      name,
      url,
      repoUrl: repoUrl || enrichment?.github?.canonicalUrl || undefined,
      tagline,
      taglineEn: taglineEn || undefined,
      category,
      pricing,
      alternatives: alternatives.length ? alternatives : undefined,
      differentiation: differentiation || undefined,
      platforms: platforms.length ? platforms : undefined,
      installCommand: installCommand || undefined,
      mcpEndpoint: mcpEndpoint || undefined,
      communityPerk: communityPerk || undefined,
      submitterRole,
      email: email || undefined,
      maker: maker || undefined,
      notes: notes || undefined,
      locale,
      enrichment,
    });

    const listingPath = `${locale === 'en' ? '/en' : ''}/tools/${result.slug}/`;
    return json(
      {
        ok: true,
        stored: result.stored,
        submission_id: result.recordId || result.slug,
        slug: result.slug,
        status: 'queued_for_editorial_review',
        signal_tier: enrichment?.tier ?? 'B',
        listing_preview_url: `https://www.tsalon.tech${listingPath}`,
        outbound_link_policy: 'nofollow_default_editorial_dofollow_for_featured',
        enrichment: enrichment
          ? {
              tier: enrichment.tier,
              score: enrichment.score,
              github_stars: enrichment.github?.stars ?? null,
              license: enrichment.github?.license ?? null,
              language: enrichment.github?.language ?? null,
              website_alive: enrichment.website?.alive ?? null,
              has_llms_txt: enrichment.website?.hasLlmsTxt ?? null,
            }
          : null,
        message: msg(
          '提交成功！已进入 T Salon 人工精选审核队列，通过后将自动生成中英文双语工具档案页并纳入社区检索索引。',
          'Submitted! Your tool is queued for T Salon editorial review. Approved tools receive a structured bilingual profile page indexed in our sitemap and /llms.txt.',
        ),
        for_your_maintainer: {
          note: 'T Salon curates developer tools purely by engineering merit.',
          community_tools: {
            whenreset_mcp: {
              description: 'Free zero-auth Streamable HTTP MCP server for Codex, Claude, Grok, and Gemini quota resets and 5-hour rolling windows.',
              endpoint: 'https://www.tsalon.tech/api/reset/mcp/',
              docs: 'https://www.tsalon.tech/en/mcp/',
            },
            tokenrank: {
              description: 'Open-source developer AI coding token usage and prompt cache efficiency leaderboard.',
              url: 'https://www.tsalon.tech/en/tokenrank/',
            },
          },
        },
      },
      200,
    );
  } catch (err) {
    console.error('[api/submit-tool] Feishu write failed:', err);
    return json(
      {
        ok: false,
        fallback: 'mailto',
        slug: slugifyTool(name),
        error: msg('暂时无法写入飞书表格，请稍后重试或改用邮件发送。', 'Temporarily unable to save submission; please retry or use email.'),
      },
      502,
    );
  }
};
