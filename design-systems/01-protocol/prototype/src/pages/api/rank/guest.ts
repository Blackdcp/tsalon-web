import type { APIRoute } from 'astro';
import { createHash, randomBytes } from 'node:crypto';
import { getOrCreateUploadToken, isStorageConfigured, kv, saveUserInfo } from '../../../lib/kv.ts';
import { getSupabaseClient } from '../../../lib/supabase-store.ts';

export const prerender = false;

const RATE_WINDOW_MS = 3_600_000;
const RATE_MAX_PER_IP = 8;
const GLOBAL_HOURLY_GUEST_CAP = 50;
const MAX_TRACKED_IPS = 2_000;
const ipHits = new Map<string, number[]>();

const RESERVED_NAMES = new Set(['admin', 'administrator', 'root', 'system', 'official', 'tsalon', 't salon']);

export function sanitizeGuestName(raw: unknown): { ok: true; name: string } | { ok: false; message: string } {
  if (typeof raw !== 'string') {
    return { ok: false, message: '请输入 2–24 个字的昵称 / Please enter a nickname (2–24 characters).' };
  }
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const chars = [...cleaned];
  if (chars.length < 2 || chars.length > 24) {
    return { ok: false, message: '昵称长度需在 2–24 个字符之间 / Nickname must be 2–24 characters.' };
  }
  if (/^[\p{P}\p{S}\s]+$/u.test(cleaned)) {
    return { ok: false, message: '昵称不能仅包含标点符号 / Nickname cannot be punctuation only.' };
  }
  if (RESERVED_NAMES.has(cleaned.toLowerCase())) {
    return { ok: false, message: '该昵称为系统保留名称，请换一个 / That name is reserved.' };
  }
  return { ok: true, name: cleaned };
}

function checkLocalRateLimit(ipHash: string, now = Date.now()): boolean {
  if (ipHits.size >= MAX_TRACKED_IPS) {
    for (const [key, stamps] of ipHits.entries()) {
      const fresh = stamps.filter((t) => now - t < RATE_WINDOW_MS);
      if (fresh.length === 0) ipHits.delete(key);
      else ipHits.set(key, fresh);
    }
  }
  const prev = (ipHits.get(ipHash) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX_PER_IP) {
    ipHits.set(ipHash, prev);
    return false;
  }
  prev.push(now);
  ipHits.set(ipHash, prev);
  return true;
}

async function checkSharedRateLimit(ipHash: string): Promise<boolean> {
  if (kv) {
    try {
      const key = `ratelimit:guest:${ipHash}`;
      const count = await kv.incr(key);
      if (count === 1) await kv.expire(key, Math.ceil(RATE_WINDOW_MS / 1000));
      if (count > RATE_MAX_PER_IP) return false;
    } catch {}
  }
  const sb = getSupabaseClient();
  if (sb) {
    try {
      const sinceIso = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
      const recent = await sb.select<{ user_id: string }>(
        `tr_users?user_id=like.${encodeURIComponent('guest_*')}&created_at=gte.${encodeURIComponent(sinceIso)}&select=user_id&limit=${GLOBAL_HOURLY_GUEST_CAP + 1}`,
      );
      if (recent.length >= GLOBAL_HOURLY_GUEST_CAP) return false;
    } catch {}
  }
  return true;
}

function clientIpFrom(request: Request): string {
  // Prefer Vercel's trusted edge header before generic forwarded headers.
  const vercelIp = (request.headers.get('x-vercel-forwarded-for') || '').split(',')[0]?.trim();
  if (vercelIp) return vercelIp;
  const xff = (request.headers.get('x-forwarded-for') || '').split(',')[0]?.trim();
  return xff || request.headers.get('x-real-ip')?.trim() || 'unknown';
}

export const POST: APIRoute = async ({ request }) => {
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
  };

  try {
    const ipHash = createHash('sha256').update(clientIpFrom(request)).digest('hex').slice(0, 16);
    if (!checkLocalRateLimit(ipHash) || !(await checkSharedRateLimit(ipHash))) {
      return new Response(
        JSON.stringify({ success: false, message: '操作过于频繁，请稍后再试 / Too many requests, please try again later.' }),
        { status: 429, headers: jsonHeaders },
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return new Response(
        JSON.stringify({ success: false, message: '请求格式无效 / Invalid JSON body.' }),
        { status: 400, headers: jsonHeaders },
      );
    }

    const validated = sanitizeGuestName(body?.name);
    if (!validated.ok) {
      return new Response(
        JSON.stringify({ success: false, message: validated.message }),
        { status: 400, headers: jsonHeaders },
      );
    }

    if (!isStorageConfigured()) {
      return new Response(
        JSON.stringify({ success: false, message: 'Database not configured' }),
        { status: 500, headers: jsonHeaders },
      );
    }

    const userId = `guest_${randomBytes(6).toString('hex')}`;
    await saveUserInfo(userId, {
      name: validated.name,
      login: '',
      image: '/icon-512x512.png',
    });
    const uploadToken = await getOrCreateUploadToken(userId);

    return new Response(
      JSON.stringify({
        success: true,
        userId,
        name: validated.name,
        uploadToken,
        profileUrl: `/tokenrank/user/${userId}/`,
      }),
      { status: 200, headers: jsonHeaders },
    );
  } catch (error) {
    console.error('[rank/guest] failed:', error);
    return new Response(
      JSON.stringify({ success: false, message: '创建失败，请稍后重试 / Failed to create profile.' }),
      { status: 500, headers: jsonHeaders },
    );
  }
};
