import type { APIRoute } from 'astro';
import { getFeishuBitableConfig, slugifyTool, submitToolToFeishu } from '../../lib/feishu-bitable';

export const prerender = false;

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 6;
const bucket = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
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

export const POST: APIRoute = async ({ request, clientAddress }) => {
  let raw: Record<string, unknown>;
  try {
    raw = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: 'Invalid JSON payload.' }, 400);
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

  const name = String(raw.name ?? '').trim().slice(0, 80);
  const url = String(raw.url ?? '').trim().slice(0, 2048);
  const tagline = String(raw.tagline ?? '').trim().slice(0, 200);
  const category = String(raw.category ?? '').trim().slice(0, 60);
  const email = String(raw.email ?? '').trim().slice(0, 254);
  const notes = String(raw.notes ?? '').trim().slice(0, 1000);

  if (!name) return json({ ok: false, error: msg('请填写产品或工具名称。', 'Please enter the tool or project name.') }, 400);
  if (!/^https?:\/\/.+\..+/.test(url)) return json({ ok: false, error: msg('请填写以 https:// 开头的有效官网或仓库链接。', 'Please enter a valid URL starting with https://.') }, 400);
  if (!tagline) return json({ ok: false, error: msg('请填写一句话介绍。', 'Please add a one-line description.') }, 400);
  if (!category) return json({ ok: false, error: msg('请选择一个工具分类。', 'Please select a category.') }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: msg('请填写有效的联系邮箱。', 'Please enter a valid contact email.') }, 400);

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

  try {
    const result = await submitToolToFeishu({ name, url, tagline, category, email, notes, locale });
    return json(
      {
        ok: true,
        stored: result.stored,
        slug: result.slug,
        message: msg(
          '提交成功！你的工具已进入审核队列，审核通过后将自动上架到 T Salon 工具目录并邮件通知你。',
          'Submitted! Your tool is queued for review. Once approved, it will go live in T Salon Tools and we will notify you by email.',
        ),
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
