import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type SubmitterRole = 'maker' | 'user';
export type ToolPricingModel = 'open_source' | 'free' | 'freemium' | 'paid' | 'beta';
export type SignalTier = 'A' | 'B' | 'C';

export interface GithubRepoSignal {
  owner: string;
  repo: string;
  canonicalUrl: string;
  stars: number;
  forks: number;
  license?: string;
  language?: string;
  pushedAt?: string;
  archived: boolean;
  description?: string;
  homepage?: string;
}

export interface WebsiteSignal {
  checkedUrl: string;
  alive: boolean;
  httpStatus?: number;
  title?: string;
  hasDocsLink: boolean;
  hasPricingLink: boolean;
  hasLlmsTxt: boolean;
  looksWaitlistOnly: boolean;
}

export interface ToolEnrichmentResult {
  tier: SignalTier;
  tierLabel: string;
  score: number;
  reasons: string[];
  github?: GithubRepoSignal;
  website?: WebsiteSignal;
  enrichedAt: string;
}

export interface EnrichmentInput {
  name: string;
  url: string;
  repoUrl?: string;
  tagline: string;
  taglineEn?: string;
  pricing?: ToolPricingModel;
  differentiation?: string;
  alternatives?: string[];
  platforms?: string[];
  installCommand?: string;
  communityPerk?: string;
  submitterRole?: SubmitterRole;
  notes?: string;
}

export interface EnrichmentDeps {
  fetcher?: typeof fetch;
  lookup?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
  githubToken?: string;
  timeoutMs?: number;
  now?: () => number;
}

const DEFAULT_TIMEOUT_MS = 2_500;
const MAX_HTML_BYTES = 65_536; // 64KB cap — fast, zero-memory-risk
const MAX_REDIRECTS = 3;
const ENRICHER_UA = 'TSalon-ToolEnricher/1.0 (+https://www.tsalon.tech/submit/)';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

const GITHUB_RESERVED_OWNERS = new Set([
  'about',
  'account',
  'apps',
  'collections',
  'contact',
  'customer-stories',
  'enterprise',
  'events',
  'explore',
  'features',
  'issues',
  'login',
  'logout',
  'marketplace',
  'new',
  'notifications',
  'organizations',
  'orgs',
  'pricing',
  'pulls',
  'readme',
  'search',
  'security',
  'session',
  'settings',
  'signup',
  'site',
  'sponsors',
  'team',
  'topics',
  'trending',
]);

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function inIpv4Cidr(addr: number, base: string, prefixLen: number): boolean {
  const baseInt = parseIpv4ToUint32(base);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return (addr & mask) === (baseInt & mask);
}

function expandIpv6(ip: string): number[] | null {
  let clean = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx !== -1) clean = clean.slice(0, zoneIdx);

  const lastColon = clean.lastIndexOf(':');
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes('.')) {
    const v4 = parseIpv4ToUint32(clean.slice(lastColon + 1));
    if (v4 === null) return null;
    clean = `${clean.slice(0, lastColon)}:${((v4 >>> 16) & 0xffff).toString(16)}:${(v4 & 0xffff).toString(16)}`;
  }

  const halves = clean.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;

  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(parseInt(g, 16));
  }
  return nums;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '');
  const version = isIP(ip);
  if (version === 4) {
    const num = parseIpv4ToUint32(ip);
    if (num === null) return true;
    const blockedRanges: Array<[string, number]> = [
      ['0.0.0.0', 8],
      ['10.0.0.0', 8],
      ['100.64.0.0', 10],
      ['127.0.0.0', 8],
      ['169.254.0.0', 16],
      ['172.16.0.0', 12],
      ['192.0.0.0', 24],
      ['192.0.2.0', 24],
      ['192.88.99.0', 24],
      ['192.168.0.0', 16],
      ['198.18.0.0', 15],
      ['198.51.100.0', 24],
      ['203.0.113.0', 24],
      ['224.0.0.0', 4],
      ['240.0.0.0', 4],
    ];
    return blockedRanges.some(([base, len]) => inIpv4Cidr(num, base, len));
  }
  if (version === 6) {
    const g = expandIpv6(ip);
    if (!g) return true;
    if (g.every((x) => x === 0)) return true;
    if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true;
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
      const mapped = `${(g[6] >>> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >>> 8) & 0xff}.${g[7] & 0xff}`;
      return isPrivateOrReservedIp(mapped);
    }
    if (g[0] === 0x0064 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
      const embedded = `${(g[6] >>> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >>> 8) & 0xff}.${g[7] & 0xff}`;
      return isPrivateOrReservedIp(embedded);
    }
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    if ((g[0] & 0xffc0) === 0xfe80) return true;
    if ((g[0] & 0xffc0) === 0xfec0) return true;
    if ((g[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

async function defaultLookup(hostname: string): Promise<Array<{ address: string; family: number }>> {
  return dnsLookup(hostname, { all: true, verbatim: true });
}

export async function isSafePublicUrl(
  rawUrl: string,
  lookup: (hostname: string) => Promise<Array<{ address: string; family: number }>> = defaultLookup,
): Promise<URL | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || BLOCKED_HOSTNAMES.has(host)) return null;
  if (
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.lan')
  ) {
    return null;
  }
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) return null;

  if (isIP(host)) {
    return isPrivateOrReservedIp(host) ? null : parsed;
  }
  if (!host.includes('.')) return null;

  try {
    const records = await lookup(host);
    if (!records || records.length === 0) return null;
    if (records.some((r) => isPrivateOrReservedIp(r.address))) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseGithubRepoUrl(rawUrl?: string | null): { owner: string; repo: string; canonicalUrl: string } | null {
  if (!rawUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  if (!owner || !repo || GITHUB_RESERVED_OWNERS.has(owner.toLowerCase())) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(owner)) return null;
  if (!/^[a-z0-9._-]{1,100}$/i.test(repo)) return null;

  return {
    owner,
    repo,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

async function readTextPrefix(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) chunks.push(value.subarray(0, remaining));
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(chunks.reduce((sum, c) => sum + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

async function safeFetchWithTimeout(
  initialUrl: string,
  method: 'GET' | 'HEAD',
  headers: Record<string, string>,
  deps: EnrichmentDeps,
  readBodyBytes = 0,
): Promise<{ status: number; finalUrl: string; body: string } | null> {
  const fetcher = deps.fetcher ?? fetch;
  const lookup = deps.lookup ?? defaultLookup;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let currentUrl = initialUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const safe = await isSafePublicUrl(currentUrl, lookup);
      if (!safe) return null;
      const res = await fetcher(safe.toString(), {
        method,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc || hop === MAX_REDIRECTS) return null;
        try {
          currentUrl = new URL(loc, safe).toString();
        } catch {
          return null;
        }
        continue;
      }
      const body =
        readBodyBytes > 0 && res.status >= 200 && res.status < 400
          ? await readTextPrefix(res, readBodyBytes)
          : '';
      return { status: res.status, finalUrl: safe.toString(), body };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGithubSignal(
  repoRef: { owner: string; repo: string; canonicalUrl: string },
  deps: EnrichmentDeps,
): Promise<GithubRepoSignal | undefined> {
  const token = deps.githubToken ?? process.env.GITHUB_TOKEN?.trim();
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(repoRef.owner)}/${encodeURIComponent(repoRef.repo)}`;
  const res = await safeFetchWithTimeout(
    apiUrl,
    'GET',
    {
      Accept: 'application/vnd.github+json',
      'User-Agent': ENRICHER_UA,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    deps,
    MAX_HTML_BYTES,
  );
  if (!res || res.status !== 200) return undefined;
  try {
    const data = JSON.parse(res.body) as {
      stargazers_count?: number;
      forks_count?: number;
      license?: { spdx_id?: string } | null;
      language?: string | null;
      pushed_at?: string;
      archived?: boolean;
      description?: string | null;
      homepage?: string | null;
    };
    const rawLicense = data.license?.spdx_id?.trim();
    const license = rawLicense && rawLicense !== 'NOASSERTION' ? rawLicense : undefined;
    return {
      owner: repoRef.owner,
      repo: repoRef.repo,
      canonicalUrl: repoRef.canonicalUrl,
      stars: Number(data.stargazers_count) || 0,
      forks: Number(data.forks_count) || 0,
      license,
      language: data.language?.trim() || undefined,
      pushedAt: data.pushed_at ? data.pushed_at.slice(0, 10) : undefined,
      archived: Boolean(data.archived),
      description: data.description?.trim().slice(0, 200) || undefined,
      homepage: data.homepage?.trim() || undefined,
    };
  } catch {
    return undefined;
  }
}

function decodeTitleEntities(raw: string): string {
  return raw
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchWebsiteSignal(url: string, deps: EnrichmentDeps): Promise<WebsiteSignal | undefined> {
  const safe = await isSafePublicUrl(url, deps.lookup);
  if (!safe) return undefined;

  const pagePromise = safeFetchWithTimeout(
    safe.toString(),
    'GET',
    {
      'User-Agent': ENRICHER_UA,
      Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
    },
    deps,
    MAX_HTML_BYTES,
  );

  const llmsUrl = `${safe.origin}/llms.txt`;
  const llmsPromise = safeFetchWithTimeout(
    llmsUrl,
    'HEAD',
    { 'User-Agent': ENRICHER_UA },
    { ...deps, timeoutMs: Math.min(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1_500) },
  );

  const [pageSettled, llmsSettled] = await Promise.allSettled([pagePromise, llmsPromise]);
  const pageRes = pageSettled.status === 'fulfilled' ? pageSettled.value : null;
  const llmsRes = llmsSettled.status === 'fulfilled' ? llmsSettled.value : null;
  const hasLlmsTxt = Boolean(llmsRes && llmsRes.status === 200);

  if (!pageRes) {
    return {
      checkedUrl: safe.toString(),
      alive: false,
      hasDocsLink: false,
      hasPricingLink: false,
      hasLlmsTxt,
      looksWaitlistOnly: false,
    };
  }

  const alive = pageRes.status >= 200 && pageRes.status < 400;
  let title: string | undefined;
  let hasDocsLink = false;
  let hasPricingLink = false;
  let looksWaitlistOnly = false;

  if (alive && pageRes.body) {
    try {
      const html = pageRes.body;
      const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
      if (titleMatch?.[1]) title = decodeTitleEntities(titleMatch[1]).slice(0, 120);
      hasDocsLink = /href=["'][^"']*(?:\/docs\b|\/documentation\b|docs\.|readme)/i.test(html);
      hasPricingLink = /href=["'][^"']*(?:\/pricing\b|\/plans\b|#pricing)/i.test(html);
      const textOnly = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const mentionsWaitlist = /(?:\b(?:join\s+the\s+waitlist|coming\s+soon|early\s+access\s+only)\b|敬请期待|预约内测)/i.test(textOnly);
      looksWaitlistOnly = mentionsWaitlist && textOnly.length < 1_200 && !hasDocsLink;
    } catch {
      // fail-open
    }
  }

  return {
    checkedUrl: pageRes.finalUrl,
    alive,
    httpStatus: pageRes.status,
    title,
    hasDocsLink,
    hasPricingLink,
    hasLlmsTxt,
    looksWaitlistOnly,
  };
}

export function scoreSubmissionSignal(
  input: EnrichmentInput,
  github?: GithubRepoSignal,
  website?: WebsiteSignal,
  nowMs: number = Date.now(),
): { tier: SignalTier; tierLabel: string; score: number; reasons: string[] } {
  let score = 20;
  const reasons: string[] = [];

  if (github) {
    if (github.archived) {
      score -= 15;
      reasons.push('GitHub 仓库已归档');
    } else {
      score += 15;
      reasons.push(`开源仓库活跃 (${github.stars}★)`);
    }
    if (github.stars >= 1000) score += 25;
    else if (github.stars >= 200) score += 20;
    else if (github.stars >= 50) score += 12;
    else if (github.stars >= 10) score += 5;

    if (github.pushedAt) {
      const ageDays = Math.floor((nowMs - new Date(github.pushedAt).getTime()) / 86_400_000);
      if (Number.isFinite(ageDays)) {
        if (ageDays <= 180) {
          score += 10;
          reasons.push(`近期更新 (${github.pushedAt})`);
        } else if (ageDays > 730) {
          score -= 10;
          reasons.push(`超两年未更新 (${github.pushedAt})`);
        }
      }
    }
    if (github.license) {
      score += 5;
      reasons.push(`协议 ${github.license}`);
    }
  }

  if (website) {
    if (website.alive) {
      score += 10;
      if (website.hasDocsLink) {
        score += 5;
        reasons.push('有公开文档');
      }
      if (website.hasPricingLink) score += 3;
      if (website.hasLlmsTxt) {
        score += 5;
        reasons.push('支持 /llms.txt');
      }
      if (website.looksWaitlistOnly) {
        score -= 18;
        reasons.push('疑似仅 Waitlist 空壳页');
      }
    } else {
      score -= 20;
      reasons.push(`官网不可达${website.httpStatus ? ` (HTTP ${website.httpStatus})` : ''}`);
    }
  }

  const hasDiff = Boolean(input.differentiation && input.differentiation.trim().length >= 16);
  const hasAlts = Boolean(input.alternatives && input.alternatives.length > 0);
  if (hasDiff || hasAlts) {
    score += hasDiff && hasAlts ? 15 : 10;
    if (hasAlts) reasons.push(`明确替代品 (${input.alternatives!.slice(0, 3).join(', ')})`);
  } else if (!github) {
    score -= 10;
    reasons.push('缺少差异化与替代品说明');
  }

  if (input.taglineEn && input.taglineEn.trim().length >= 12) {
    score += 5;
    reasons.push('含英文简介');
  }
  if (input.installCommand?.trim() || (input.platforms && input.platforms.length > 0)) {
    score += 5;
  }
  if (input.communityPerk?.trim()) {
    score += 5;
    reasons.push('附社区读者福利');
  }
  if (input.submitterRole === 'user') {
    score += 5;
    reasons.push('社区用户推荐');
  }

  const clamped = Math.max(0, Math.min(100, score));
  let tier: SignalTier = 'B';
  let tierLabel = 'B级-常规待审';
  if (clamped >= 55) {
    tier = 'A';
    tierLabel = github ? 'A级-优质开源' : 'A级-高信号产品';
  } else if (clamped < 25) {
    tier = 'C';
    tierLabel = 'C级-疑似空壳/低信号';
  }

  return { tier, tierLabel, score: clamped, reasons };
}

export async function enrichToolSubmission(
  input: EnrichmentInput,
  deps: EnrichmentDeps = {},
): Promise<ToolEnrichmentResult> {
  const nowMs = deps.now ? deps.now() : Date.now();
  const repoRef = parseGithubRepoUrl(input.repoUrl) ?? parseGithubRepoUrl(input.url);
  const urlIsGithub = Boolean(parseGithubRepoUrl(input.url));

  const tasks: [Promise<GithubRepoSignal | undefined>, Promise<WebsiteSignal | undefined>] = [
    repoRef ? fetchGithubSignal(repoRef, deps) : Promise.resolve(undefined),
    !urlIsGithub ? fetchWebsiteSignal(input.url, deps) : Promise.resolve(undefined),
  ];

  const [ghSettled, webSettled] = await Promise.allSettled(tasks);
  const github = ghSettled.status === 'fulfilled' ? ghSettled.value : undefined;
  const website = webSettled.status === 'fulfilled' ? webSettled.value : undefined;

  const { tier, tierLabel, score, reasons } = scoreSubmissionSignal(input, github, website, nowMs);

  return {
    tier,
    tierLabel,
    score,
    reasons,
    github,
    website,
    enrichedAt: new Date(nowMs).toISOString(),
  };
}
