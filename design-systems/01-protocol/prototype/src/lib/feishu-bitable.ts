export interface ToolSubmissionInput {
  name: string;
  url: string;
  tagline: string;
  category: string;
  email: string;
  notes?: string;
  locale?: 'zh' | 'en';
}

export interface CommunityToolItem {
  slug: string;
  name: string;
  url: string;
  tagline: string;
  taglineEn?: string;
  category: string;
  notes?: string;
  maker?: string;
  featured?: boolean;
  publishedAt?: string;
}

const FEISHU_HOST = 'https://open.feishu.cn';

let cachedToken: { token: string; expiresAt: number } | null = null;
let cachedTools: { items: CommunityToolItem[]; expiresAt: number } | null = null;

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

export async function submitToolToFeishu(
  input: ToolSubmissionInput,
): Promise<{ stored: 'feishu' | 'fallback'; slug: string; recordId?: string }> {
  const slug = slugifyTool(input.name);
  const cfg = getFeishuBitableConfig();
  if (!cfg) return { stored: 'fallback', slug };

  const token = await getTenantAccessToken(cfg.appId, cfg.appSecret);
  const fields: Record<string, unknown> = {
    '工具名称': input.name,
    'Slug': slug,
    '官网链接': { text: input.url, link: input.url },
    '一句话介绍': input.tagline,
    '分类': input.category,
    '联系邮箱': input.email,
    '补充说明': input.notes || '',
    '语言': input.locale === 'en' ? 'en' : 'zh',
    '状态': '待审核',
    '提交时间': Date.now(),
  };

  const res = await fetch(
    `${FEISHU_HOST}/open-apis/bitable/v1/apps/${encodeURIComponent(cfg.appToken)}/tables/${encodeURIComponent(cfg.tableId)}/records`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({ fields }),
    },
  );
  const data = (await res.json()) as { code?: number; msg?: string; data?: { record?: { record_id?: string } } };
  if (!res.ok || data.code !== 0) {
    throw new Error(`Feishu Bitable insert failed: ${data.msg || res.status}`);
  }
  cachedTools = null;
  return { stored: 'feishu', slug, recordId: data.data?.record?.record_id };
}

function readTextField(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (val && typeof val === 'object') {
    const obj = val as { link?: string; text?: string };
    return (obj.link || obj.text || '').trim();
  }
  if (Array.isArray(val)) {
    return val.map((item) => readTextField(item)).filter(Boolean).join(' ').trim();
  }
  return '';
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
      const url = readTextField(f['官网链接']);
      const tagline = readTextField(f['一句话介绍']);
      if (!name || !url || !tagline) continue;
      const rawSlug = readTextField(f['Slug']);
      items.push({
        slug: rawSlug ? slugifyTool(rawSlug) : slugifyTool(name),
        name,
        url,
        tagline,
        taglineEn: readTextField(f['英文简介']) || undefined,
        category: readTextField(f['分类']) || 'other',
        notes: readTextField(f['补充说明']) || undefined,
        maker: readTextField(f['作者或团队']) || undefined,
        featured: Boolean(f['优先推荐']),
        publishedAt: typeof f['提交时间'] === 'number' ? new Date(f['提交时间']).toISOString().slice(0, 10) : undefined,
      });
    }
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
