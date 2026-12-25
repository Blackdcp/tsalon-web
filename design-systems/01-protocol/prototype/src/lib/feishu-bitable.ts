import type { SubmitterRole, ToolEnrichmentResult, ToolPricingModel } from './tool-enrichment.ts';

export interface ToolSubmissionInput {
  name: string;
  url: string;
  repoUrl?: string;
  tagline: string;
  taglineEn?: string;
  category: string;
  pricing?: ToolPricingModel;
  alternatives?: string[];
  differentiation?: string;
  platforms?: string[];
  installCommand?: string;
  mcpEndpoint?: string;
  communityPerk?: string;
  submitterRole?: SubmitterRole;
  email?: string;
  maker?: string;
  notes?: string;
  locale?: 'zh' | 'en';
  enrichment?: ToolEnrichmentResult | null;
}

export interface CommunityToolItem {
  slug: string;
  name: string;
  url: string;
  repoUrl?: string;
  tagline: string;
  taglineEn?: string;
  category: string;
  pricing?: ToolPricingModel;
  alternatives?: string[];
  differentiation?: string;
  platforms?: string[];
  installCommand?: string;
  mcpEndpoint?: string;
  communityPerk?: string;
  editorialNote?: string;
  editorialNoteEn?: string;
  githubStars?: number;
  license?: string;
  language?: string;
  notes?: string;
  maker?: string;
  featured?: boolean;
  dofollow?: boolean;
  publishedAt?: string;
}

const FEISHU_HOST = 'https://open.feishu.cn';
const META_START = '--- TSALON_META_V1 ---';
const META_END = '--- /TSALON_META_V1 ---';

let cachedToken: { token: string; expiresAt: number } | null = null;
let cachedTools: { items: CommunityToolItem[]; expiresAt: number } | null = null;
let cachedFieldMap: { fields: Map<string, number>; expiresAt: number } | null = null;

export function slugifyTool(name: string): string {
  const ascii = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (ascii.length >= 2) return ascii;
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `tool-${hash.toString(36)}`;
}

export function normalizePricingModel(raw?: string | null): ToolPricingModel | undefined {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return undefined;
  if (['open_source', 'opensource', 'open-source', 'oss', '开源', '开源免费'].includes(v)) return 'open_source';
  if (['free', '免费', '完全免费'].includes(v)) return 'free';
  if (['freemium', 'free_tier', 'free-tier', '免费层', '有免费层', '免费层 + 付费'].includes(v)) return 'freemium';
  if (['paid', 'commercial', '付费', '纯付费'].includes(v)) return 'paid';
  if (['beta', 'waitlist', '公测', '公测中', '候补'].includes(v)) return 'beta';
  return undefined;
}

export function normalizeStringList(raw: unknown, maxItems = 8, maxLen = 40): string[] {
  const list = Array.isArray(raw)
    ? raw.map((x) => String(x ?? ''))
    : typeof raw === 'string'
      ? raw.split(/[,，、;\n]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const clean = item.trim().slice(0, maxLen);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

interface StoredMetaBlock {
  repoUrl?: string;
  pricing?: ToolPricingModel;
  alternatives?: string[];
  differentiation?: string;
  platforms?: string[];
  installCommand?: string;
  mcpEndpoint?: string;
  communityPerk?: string;
  submitterRole?: SubmitterRole;
  taglineEn?: string;
  githubStars?: number;
  license?: string;
  language?: string;
  signalTier?: string;
  signalScore?: number;
}

function flattenLine(value: string): string {
  return value.trim().replace(/\s*\r?\n+\s*/g, ' ');
}

export function sanitizeExternalHttpUrl(raw?: string | null): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  const candidate = /^https?:\/\//i.test(s) ? s : /^[a-z0-9.-]+\.[a-z]{2,}(?:\/.*)?$/i.test(s) ? `https://${s}` : '';
  if (!candidate) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function buildNotesWithMetadata(input: ToolSubmissionInput): string {
  const MAX_LEN = 4800;
  const sections: string[] = [];
  if (input.enrichment) {
    const e = input.enrichment;
    const summaryBits = [
      `[${e.tierLabel} · ${e.score}分]`,
      e.github ? `GitHub ${e.github.stars}★${e.github.license ? ` · ${e.github.license}` : ''}${e.github.language ? ` · ${e.github.language}` : ''}${e.github.pushedAt ? ` · 更新 ${e.github.pushedAt}` : ''}` : null,
      e.website ? `官网 ${e.website.alive ? `HTTP ${e.website.httpStatus ?? 200}` : '不可达'}${e.website.hasLlmsTxt ? ' · 有 llms.txt' : ''}${e.website.hasDocsLink ? ' · 有文档' : ''}` : null,
      e.reasons.length ? `信号：${e.reasons.join(' / ')}` : null,
    ].filter(Boolean);
    sections.push(flattenLine(summaryBits.join(' | ')));
  }
  if (input.differentiation?.trim()) {
    sections.push(`核心差异：${flattenLine(input.differentiation)}`);
  }
  if (input.alternatives?.length) {
    sections.push(`对标/替代方案：${input.alternatives.join('、')}`);
  }
  if (input.communityPerk?.trim()) {
    sections.push(`社区读者福利：${flattenLine(input.communityPerk)}`);
  }
  if (input.notes?.trim()) {
    sections.push(input.notes.trim());
  }

  const meta: StoredMetaBlock = {};
  if (input.repoUrl) meta.repoUrl = input.repoUrl;
  if (input.pricing) meta.pricing = input.pricing;
  if (input.alternatives?.length) meta.alternatives = input.alternatives;
  if (input.differentiation?.trim()) meta.differentiation = input.differentiation.trim();
  if (input.platforms?.length) meta.platforms = input.platforms;
  if (input.installCommand?.trim()) meta.installCommand = input.installCommand.trim();
  if (input.mcpEndpoint?.trim()) meta.mcpEndpoint = input.mcpEndpoint.trim();
  if (input.communityPerk?.trim()) meta.communityPerk = input.communityPerk.trim();
  if (input.submitterRole) meta.submitterRole = input.submitterRole;
  if (input.taglineEn?.trim()) meta.taglineEn = input.taglineEn.trim();
  if (input.enrichment?.github) {
    meta.githubStars = input.enrichment.github.stars;
    if (input.enrichment.github.license) meta.license = input.enrichment.github.license;
    if (input.enrichment.github.language) meta.language = input.enrichment.github.language;
  }
  if (input.enrichment) {
    meta.signalTier = input.enrichment.tier;
    meta.signalScore = input.enrichment.score;
  }

  const metaBlock = Object.keys(meta).length > 0 ? `${META_START}\n${JSON.stringify(meta)}\n${META_END}` : '';
  const prose = sections.join('\n\n');
  if (!metaBlock) return prose.slice(0, MAX_LEN);
  if (prose.length + 2 + metaBlock.length <= MAX_LEN) {
    return prose ? `${prose}\n\n${metaBlock}` : metaBlock;
  }
  // Always keep the structured metadata block intact by trimming only human preview prose above it.
  const proseBudget = Math.max(0, MAX_LEN - metaBlock.length - 4);
  if (proseBudget === 0) return metaBlock.slice(0, MAX_LEN);
  return `${prose.slice(0, proseBudget).trimEnd()}\n\n${metaBlock}`;
}

export function extractNotesAndMetadata(rawNotes: string): {
  cleanNotes?: string;
  meta: StoredMetaBlock;
} {
  if (!rawNotes) return { meta: {} };
  let meta: StoredMetaBlock = {};
  let text = rawNotes;

  const startIdx = text.indexOf(META_START);
  const endIdx = text.indexOf(META_END);
  if (startIdx !== -1 && endIdx > startIdx) {
    const jsonChunk = text.slice(startIdx + META_START.length, endIdx).trim();
    try {
      const parsed = JSON.parse(jsonChunk) as StoredMetaBlock;
      if (parsed && typeof parsed === 'object') meta = parsed;
    } catch {
      // ignore malformed metadata block
    }
    text = `${text.slice(0, startIdx)}\n${text.slice(endIdx + META_END.length)}`;
  } else if (startIdx !== -1) {
    // Defensive: never leak an unclosed metadata marker to public pages.
    text = text.slice(0, startIdx);
  }

  // Strip auto-generated review lines so public tool pages only show clean user/editorial copy
  const cleanedLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (/^\[[ABC]级-/.test(line)) return false;
      if (/^(?:核心差异|对标\/替代方案|社区读者福利)：/.test(line)) return false;
      return true;
    });

  return {
    cleanNotes: cleanedLines.length > 0 ? cleanedLines.join('\n') : undefined,
    meta,
  };
}

export function getFeishuBitableConfig() {
  const appId = process.env.FEISHU_APP_ID?.trim();
  const appSecret = process.env.FEISHU_APP_SECRET?.trim();
  const appToken = process.env.FEISHU_BITABLE_APP_TOKEN?.trim();
  const tableId = process.env.FEISHU_BITABLE_TABLE_ID?.trim();
  if (!appId || !appSecret || !appToken || !tableId) return null;
  return { appId, appSecret, appToken, tableId };
}

async function getTenantAccessToken(appId: string, appSecret: string): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt) return cachedToken.token;
  const res = await fetch(`${FEISHU_HOST}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    signal: AbortSignal.timeout(2500),
  });
  const data = (await res.json()) as { code?: number; msg?: string; tenant_access_token?: string; expire?: number };
  if (!res.ok || data.code !== 0 || !data.tenant_access_token) {
    throw new Error(`Feishu auth failed: ${data.msg || res.status}`);
  }
  cachedToken = {
    token: data.tenant_access_token,
    expiresAt: Date.now() + Math.max(60, (data.expire ?? 7200) - 300) * 1000,
  };
  return cachedToken.token;
}

// Discover existing Feishu Bitable columns (cached 10m, fail-open) so optional columns never trigger FieldNameNotFound.
async function getBitableFieldTypes(
  token: string,
  appToken: string,
  tableId: string,
): Promise<Map<string, number>> {
  if (cachedFieldMap && Date.now() < cachedFieldMap.expiresAt) return cachedFieldMap.fields;
  try {
    const res = await fetch(
      `${FEISHU_HOST}/open-apis/bitable/v1/apps/${encodeURIComponent(appToken)}/tables/${encodeURIComponent(tableId)}/fields?page_size=100`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const data = (await res.json()) as {
      code?: number;
      data?: { items?: Array<{ field_name?: string; type?: number }> };
    };
    if (res.ok && data.code === 0 && Array.isArray(data.data?.items)) {
      const fields = new Map<string, number>();
      for (const item of data.data.items) {
        if (item.field_name && typeof item.type === 'number') {
          fields.set(item.field_name, item.type);
        }
      }
      cachedFieldMap = { fields, expiresAt: Date.now() + 10 * 60 * 1000 };
      return fields;
    }
  } catch {
    // fail-open: only write guaranteed baseline fields
  }
  return new Map();
}

function setOptionalField(
  fields: Record<string, unknown>,
  fieldTypes: Map<string, number>,
  name: string,
  value: unknown,
): void {
  if (value === undefined || value === null || value === '') return;
  const type = fieldTypes.get(name);
  if (type === undefined) return;
  if (type === 15 && typeof value === 'string') {
    // Feishu URL field
    fields[name] = { text: value, link: value };
  } else if (type === 2) {
    // Feishu Number field
    const num = Number(value);
    if (Number.isFinite(num)) fields[name] = num;
  } else if (type === 7) {
    // Feishu Checkbox field
    fields[name] = Boolean(value);
  } else if (type === 4) {
    // Feishu MultiSelect field
    fields[name] = Array.isArray(value) ? value.map(String) : [String(value)];
  } else if (type === 1 || type === 3) {
    // Feishu Text or SingleSelect field
    fields[name] = Array.isArray(value) ? value.join(', ') : String(value);
  }
}

export async function submitToolToFeishu(
  input: ToolSubmissionInput,
): Promise<{ stored: 'feishu' | 'fallback'; slug: string; recordId?: string }> {
  const slug = slugifyTool(input.name);
  const cfg = getFeishuBitableConfig();
  if (!cfg) return { stored: 'fallback', slug };

  const token = await getTenantAccessToken(cfg.appId, cfg.appSecret);
  const fieldTypes = await getBitableFieldTypes(token, cfg.appToken, cfg.tableId);

  const baseFields: Record<string, unknown> = {
    '工具名称': input.name,
    'Slug': slug,
    '官网链接': { text: input.url, link: input.url },
    '一句话介绍': input.tagline,
    '分类': input.category,
    '联系邮箱': input.email || '',
    '补充说明': buildNotesWithMetadata(input),
    '语言': input.locale === 'en' ? 'en' : 'zh',
    '状态': '待审核',
    '提交时间': Date.now(),
  };
  const fields: Record<string, unknown> = { ...baseFields };

  // Optional columns: automatically populated ONLY if present in the user's Feishu Bitable schema.
  setOptionalField(fields, fieldTypes, '英文简介', input.taglineEn);
  setOptionalField(fields, fieldTypes, '作者或团队', input.maker);
  setOptionalField(fields, fieldTypes, '开源仓库', input.repoUrl);
  setOptionalField(fields, fieldTypes, '定价模式', input.pricing);
  setOptionalField(fields, fieldTypes, '替代方案', input.alternatives);
  setOptionalField(fields, fieldTypes, '核心差异', input.differentiation);
  setOptionalField(fields, fieldTypes, '支持平台', input.platforms);
  setOptionalField(fields, fieldTypes, '安装命令', input.installCommand);
  setOptionalField(fields, fieldTypes, '社区福利', input.communityPerk);
  setOptionalField(fields, fieldTypes, '提交身份', input.submitterRole === 'user' ? '用户推荐' : '开发者自荐');
  if (input.enrichment) {
    setOptionalField(fields, fieldTypes, '信号等级', input.enrichment.tierLabel);
    setOptionalField(fields, fieldTypes, '信号分', input.enrichment.score);
    if (input.enrichment.github) {
      setOptionalField(fields, fieldTypes, 'GitHub Stars', input.enrichment.github.stars);
      setOptionalField(fields, fieldTypes, '开源协议', input.enrichment.github.license);
      setOptionalField(fields, fieldTypes, '主语言', input.enrichment.github.language);
    }
  }

  const endpoint = `${FEISHU_HOST}/open-apis/bitable/v1/apps/${encodeURIComponent(cfg.appToken)}/tables/${encodeURIComponent(cfg.tableId)}/records`;
  const postRecord = async (payload: Record<string, unknown>) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ fields: payload }),
    });
    const data = (await res.json()) as { code?: number; msg?: string; data?: { record?: { record_id?: string } } };
    return { res, data };
  };

  let { res, data } = await postRecord(fields);
  // If an optional Feishu column had an incompatible type/select constraint, retry once with baseline fields only.
  if ((!res.ok || data.code !== 0) && Object.keys(fields).length > Object.keys(baseFields).length) {
    cachedFieldMap = null;
    ({ res, data } = await postRecord(baseFields));
  }
  if (!res.ok || data.code !== 0) {
    throw new Error(`Feishu Bitable insert failed: ${data.msg || res.status}`);
  }
  cachedTools = null;
  return { stored: 'feishu', slug, recordId: data.data?.record?.record_id };
}

function readTextField(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  if (val && typeof val === 'object') {
    const obj = val as { link?: string; text?: string };
    return (obj.link || obj.text || '').trim();
  }
  if (Array.isArray(val)) {
    return val.map((item) => readTextField(item)).filter(Boolean).join(', ').trim();
  }
  return '';
}

function readNumberField(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) return Number(val.trim());
  return undefined;
}

export async function fetchApprovedCommunityTools(): Promise<CommunityToolItem[]> {
  if (cachedTools && Date.now() < cachedTools.expiresAt) return cachedTools.items;
  const cfg = getFeishuBitableConfig();
  if (!cfg) return [];

  try {
    const token = await getTenantAccessToken(cfg.appId, cfg.appSecret);
    const res = await fetch(
      `${FEISHU_HOST}/open-apis/bitable/v1/apps/${encodeURIComponent(cfg.appToken)}/tables/${encodeURIComponent(cfg.tableId)}/records?page_size=200`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(2500),
      },
    );
    const data = (await res.json()) as {
      code?: number;
      data?: { items?: Array<{ fields?: Record<string, unknown> }> };
    };
    if (!res.ok || data.code !== 0 || !Array.isArray(data.data?.items)) return [];

    const items: CommunityToolItem[] = [];
    for (const row of data.data.items) {
      const f = row.fields ?? {};
      const status = readTextField(f['状态']).toLowerCase();
      if (!['已上架', 'published', 'approved', 'live'].includes(status)) continue;
      const name = readTextField(f['工具名称']);
      const url = sanitizeExternalHttpUrl(readTextField(f['官网链接']));
      const tagline = readTextField(f['一句话介绍']);
      if (!name || !url || !tagline) continue;

      const rawSlug = readTextField(f['Slug']);
      const rawNotes = readTextField(f['补充说明']);
      const { cleanNotes, meta } = extractNotesAndMetadata(rawNotes);

      const featured = Boolean(f['优先推荐']);
      const explicitDofollow = typeof f['Dofollow'] === 'boolean' ? f['Dofollow'] : undefined;
      const dofollow = explicitDofollow ?? featured;

      const alternatives = normalizeStringList(readTextField(f['替代方案']) || meta.alternatives, 8, 48);
      const platforms = normalizeStringList(readTextField(f['支持平台']) || meta.platforms, 8, 32);
      const pricing = normalizePricingModel(readTextField(f['定价模式'])) ?? meta.pricing;
      const repoUrl = sanitizeExternalHttpUrl(readTextField(f['开源仓库']) || meta.repoUrl);
      const differentiation = readTextField(f['核心差异']) || meta.differentiation || undefined;
      const installCommand = readTextField(f['安装命令']) || meta.installCommand || undefined;
      const mcpEndpoint = sanitizeExternalHttpUrl(meta.mcpEndpoint);
      const communityPerk = readTextField(f['社区福利']) || meta.communityPerk || undefined;
      const editorialNote = readTextField(f['编辑短评']) || undefined;
      const editorialNoteEn = readTextField(f['英文短评']) || undefined;
      const githubStars = readNumberField(f['GitHub Stars']) ?? meta.githubStars;
      const license = readTextField(f['开源协议']) || meta.license || undefined;
      const language = readTextField(f['主语言']) || meta.language || undefined;

      items.push({
        slug: rawSlug ? slugifyTool(rawSlug) : slugifyTool(name),
        name,
        url,
        repoUrl,
        tagline,
        taglineEn: readTextField(f['英文简介']) || meta.taglineEn || undefined,
        category: readTextField(f['分类']) || 'other',
        pricing,
        alternatives: alternatives.length ? alternatives : undefined,
        differentiation,
        platforms: platforms.length ? platforms : undefined,
        installCommand,
        mcpEndpoint,
        communityPerk,
        editorialNote,
        editorialNoteEn,
        githubStars,
        license,
        language,
        notes: cleanNotes,
        maker: readTextField(f['作者或团队']) || undefined,
        featured,
        dofollow,
        publishedAt: typeof f['提交时间'] === 'number' ? new Date(f['提交时间']).toISOString().slice(0, 10) : undefined,
      });
    }

    items.sort((a, b) => {
      if (Boolean(b.featured) !== Boolean(a.featured)) return b.featured ? 1 : -1;
      if ((b.githubStars ?? 0) !== (a.githubStars ?? 0)) return (b.githubStars ?? 0) - (a.githubStars ?? 0);
      return (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '');
    });

    cachedTools = { items, expiresAt: Date.now() + 5 * 60 * 1000 };
    return items;
  } catch (err) {
    console.error('[feishu-bitable] fetchApprovedCommunityTools error:', err);
    return [];
  }
}

export async function fetchApprovedCommunityToolBySlug(slug: string): Promise<CommunityToolItem | null> {
  const list = await fetchApprovedCommunityTools();
  return list.find((item) => item.slug === slug) ?? null;
}
