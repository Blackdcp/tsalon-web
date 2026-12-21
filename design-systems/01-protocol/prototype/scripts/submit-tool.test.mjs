import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import {
  enrichToolSubmission,
  isPrivateOrReservedIp,
  isSafePublicUrl,
  parseGithubRepoUrl,
  scoreSubmissionSignal,
} from '../src/lib/tool-enrichment.ts';
import {
  buildNotesWithMetadata,
  extractNotesAndMetadata,
  normalizePricingModel,
  normalizeStringList,
  sanitizeExternalHttpUrl,
  slugifyTool,
} from '../src/lib/feishu-bitable.ts';
import { getSubmitSchemaDoc, handleSubmitToolPost, normalizeCategory } from '../src/lib/submit-tool-handler.ts';

const root = process.cwd();

test('SSRF protection rejects private, loopback, metadata, and malformed hosts', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.0.0.5',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.10',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `expected ${ip} to be blocked`);
  }
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false);

  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const privateLookup = async () => [{ address: '10.0.0.8', family: 4 }];

  assert.equal(await isSafePublicUrl('http://localhost:3000', publicLookup), null);
  assert.equal(await isSafePublicUrl('http://127.0.0.1/admin', publicLookup), null);
  assert.equal(await isSafePublicUrl('http://169.254.169.254/latest/meta-data/', publicLookup), null);
  assert.equal(await isSafePublicUrl('http://0x7f000001/', publicLookup), null);
  assert.equal(await isSafePublicUrl('file:///etc/passwd', publicLookup), null);
  assert.equal(await isSafePublicUrl('https://user:pass@example.com', publicLookup), null);
  assert.equal(await isSafePublicUrl('https://rebind.example.com', privateLookup), null);

  const ok = await isSafePublicUrl('https://example.dev/docs', publicLookup);
  assert.equal(ok?.hostname, 'example.dev');
});

test('parseGithubRepoUrl parses valid repo URLs and rejects GitHub non-repo paths', () => {
  assert.deepEqual(parseGithubRepoUrl('https://github.com/Code-T/tsalon.tech'), {
    owner: 'Code-T',
    repo: 'tsalon.tech',
    canonicalUrl: 'https://github.com/Code-T/tsalon.tech',
  });
  assert.deepEqual(parseGithubRepoUrl('https://github.com/org/my-cli.git'), {
    owner: 'org',
    repo: 'my-cli',
    canonicalUrl: 'https://github.com/org/my-cli',
  });
  assert.equal(parseGithubRepoUrl('https://github.com/orgs/Code-T'), null);
  assert.equal(parseGithubRepoUrl('https://github.com/topics/mcp'), null);
  assert.equal(parseGithubRepoUrl('https://gitlab.com/org/repo'), null);
});

test('zero-cost enrichment scores active open-source tools as A-tier and waitlist/dead pages as C-tier', async () => {
  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const fakeFetcher = async (url, init) => {
    const s = String(url);
    if (s === 'https://api.github.com/repos/org/mcp-debugger') {
      return new Response(
        JSON.stringify({
          stargazers_count: 420,
          forks_count: 35,
          license: { spdx_id: 'MIT' },
          language: 'TypeScript',
          pushed_at: '2026-12-10T00:00:00Z',
          archived: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (s === 'https://mcp-debugger.dev/llms.txt' && init?.method === 'HEAD') {
      return new Response(null, { status: 200 });
    }
    if (s === 'https://mcp-debugger.dev/') {
      return new Response(
        '<html><head><title>MCP Debugger</title></head><body><a href="/docs">Docs</a><a href="/pricing">Pricing</a></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html' } },
      );
    }
    return new Response('Not found', { status: 404 });
  };

  const enriched = await enrichToolSubmission(
    {
      name: 'MCP Debugger',
      url: 'https://mcp-debugger.dev/',
      repoUrl: 'https://github.com/org/mcp-debugger',
      tagline: 'Local CLI for replaying MCP JSON-RPC calls',
      taglineEn: 'Local CLI for replaying MCP JSON-RPC calls',
      pricing: 'open_source',
      differentiation: 'Replays JSON-RPC traces from git fixtures with zero login.',
      alternatives: ['Postman', 'MCP Inspector'],
      platforms: ['CLI', 'MCP'],
      installCommand: 'npx mcp-debugger',
      submitterRole: 'maker',
    },
    {
      fetcher: fakeFetcher,
      lookup: publicLookup,
      now: () => new Date('2026-12-20T00:00:00Z').getTime(),
    },
  );

  assert.equal(enriched.tier, 'A');
  assert.equal(enriched.github?.stars, 420);
  assert.equal(enriched.github?.license, 'MIT');
  assert.equal(enriched.website?.alive, true);
  assert.equal(enriched.website?.hasDocsLink, true);
  assert.equal(enriched.website?.hasLlmsTxt, true);

  const deadScore = scoreSubmissionSignal(
    {
      name: 'Empty Shell',
      url: 'https://dead.example.com',
      tagline: 'AI magic',
    },
    undefined,
    {
      checkedUrl: 'https://dead.example.com',
      alive: false,
      httpStatus: 503,
      hasDocsLink: false,
      hasPricingLink: false,
      hasLlmsTxt: false,
      looksWaitlistOnly: false,
    },
  );
  assert.equal(deadScore.tier, 'C');
});

test('enrichment is strictly fail-open when network or GitHub throws', async () => {
  const failingFetcher = async () => {
    throw new Error('ECONNRESET');
  };
  const enriched = await enrichToolSubmission(
    {
      name: 'Offline Test Tool',
      url: 'https://example.dev',
      repoUrl: 'https://github.com/org/repo',
      tagline: 'Developer CLI',
      differentiation: 'Runs locally without external dependencies.',
      alternatives: ['OldCLI'],
    },
    {
      fetcher: failingFetcher,
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    },
  );
  assert.ok(['A', 'B', 'C'].includes(enriched.tier));
  assert.equal(enriched.github, undefined);
});

test('structured metadata round-trips through Feishu notes while stripping internal lines from public copy', () => {
  const encoded = buildNotesWithMetadata({
    name: 'TraceKit',
    url: 'https://tracekit.dev',
    repoUrl: 'https://github.com/org/tracekit',
    tagline: '开源 MCP 链路追踪工具',
    taglineEn: 'Open-source MCP trace debugger',
    category: 'agents',
    pricing: 'open_source',
    alternatives: ['LangSmith', 'Postman'],
    differentiation: '纯本地零上报，直接回放 stdio/HTTP 报文。',
    platforms: ['CLI', 'MCP'],
    installCommand: 'npx tracekit',
    communityPerk: 'T Salon 读者免排队内测',
    submitterRole: 'maker',
    notes: '支持 macOS 和 Linux。',
    enrichment: {
      tier: 'A',
      tierLabel: 'A级-优质开源',
      score: 88,
      reasons: ['开源仓库活跃 (310★)'],
      github: {
        owner: 'org',
        repo: 'tracekit',
        canonicalUrl: 'https://github.com/org/tracekit',
        stars: 310,
        forks: 20,
        license: 'Apache-2.0',
        language: 'Rust',
        pushedAt: '2026-12-15',
        archived: false,
      },
      enrichedAt: '2026-12-20T00:00:00.000Z',
    },
  });

  assert.match(encoded, /A级-优质开源/);
  const { cleanNotes, meta } = extractNotesAndMetadata(encoded);
  assert.equal(cleanNotes, '支持 macOS 和 Linux。');
  assert.equal(meta.repoUrl, 'https://github.com/org/tracekit');
  assert.equal(meta.pricing, 'open_source');
  assert.deepEqual(meta.alternatives, ['LangSmith', 'Postman']);
  assert.equal(meta.githubStars, 310);
  assert.equal(meta.license, 'Apache-2.0');
  assert.equal(meta.installCommand, 'npx tracekit');
  assert.equal(meta.taglineEn, 'Open-source MCP trace debugger');
  assert.equal(normalizePricingModel('开源免费'), 'open_source');
  assert.deepEqual(normalizeStringList('Postman, Charles，Postman'), ['Postman', 'Charles']);
  assert.equal(slugifyTool('TraceKit CLI'), 'tracekit-cli');
});

test('submit API enforces honeypot, differentiation gate, maker vs user email rules, and exposes agent schema', async () => {
  const schema = getSubmitSchemaDoc();
  assert.equal(schema.editorial_policy.curation, 'merit_based_editorial_review');
  assert.equal(schema.endpoint, 'POST https://www.tsalon.tech/api/submit/');

  const makePost = (payload, ip) =>
    handleSubmitToolPost({
      request: new Request('https://www.tsalon.tech/api/submit/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': ip,
        },
        body: JSON.stringify(payload),
      }),
      clientAddress: ip,
    });

  // 1. Honeypot trap
  const hpRes = await makePost({ website: 'https://spam.bot', name: 'Spam' }, '198.51.100.1');
  assert.equal(hpRes.status, 200);
  assert.equal((await hpRes.json()).stored, 'filtered');

  // 2. Missing differentiation/alternatives/repo rejected with 422
  const thinRes = await makePost(
    {
      name: 'Generic Wrapper',
      url: 'https://wrapper.example.com',
      tagline: 'AI wrapper',
      category: 'coding',
      email: 'maker@example.com',
    },
    '198.51.100.2',
  );
  assert.equal(thinRes.status, 422);
  assert.equal((await thinRes.json()).code, 'MISSING_DIFFERENTIATION');

  // 3. Maker submission without email rejected with 400
  const makerNoEmail = await makePost(
    {
      name: 'No Email Tool',
      url: 'https://tool.example.com',
      tagline: 'Useful CLI',
      category: 'coding',
      differentiation: 'Faster than existing tools.',
      submitter_role: 'maker',
    },
    '198.51.100.3',
  );
  assert.equal(makerNoEmail.status, 400);

  // 4. User recommendation without email passes validation (reaches 503 fallback when Feishu unconfigured)
  const prevAppId = process.env.FEISHU_APP_ID;
  delete process.env.FEISHU_APP_ID;
  try {
    const userNoEmail = await makePost(
      {
        name: 'Great OSS Tool',
        url: 'https://oss.example.com',
        tagline: 'Zero-config terminal tool',
        category: 'opensource',
        pricing: 'open_source',
        differentiation: 'Replaces heavy GUI clients with a 5MB binary.',
        submitter_role: 'user',
      },
      '198.51.100.4',
    );
    assert.equal(userNoEmail.status, 503);
    const body = await userNoEmail.json();
    assert.equal(body.fallback, 'mailto');
    assert.equal(body.slug, 'great-oss-tool');
  } finally {
    if (prevAppId !== undefined) process.env.FEISHU_APP_ID = prevAppId;
  }
});

test('submit and tool detail pages have no badge UI, protect outbound links with nofollow by default, and expose SEO/GEO feeds', () => {
  const submitPage = readFileSync(resolve(root, 'src/components/SubmitToolPage.astro'), 'utf8');
  assert.doesNotMatch(submitPage, /submit-badge-box|submit-free-tag|badgeEmbeds|FEATURED ON|无需徽章|无需挂徽章|badge-free/i);
  assert.match(submitPage, /submitterRole/);
  assert.match(submitPage, /differentiation/);
  assert.match(submitPage, /POST \/api\/submit\//);

  const detailPage = readFileSync(resolve(root, 'src/components/CommunityToolDetailPage.astro'), 'utf8');
  assert.doesNotMatch(detailPage, /submit-badge-picker|badgeEmbeds|FEATURED ON|无需挂徽章|badge-free/i);
  assert.match(detailPage, /nofollow noopener noreferrer/);
  assert.match(detailPage, /SoftwareApplication/);
  assert.match(detailPage, /codeRepository/);

  const client = readFileSync(resolve(root, 'src/lib/feishu-bitable.ts'), 'utf8');
  assert.match(client, /open-apis\/auth\/v3\/tenant_access_token\/internal/);
  assert.match(client, /open-apis\/bitable\/v1\/apps/);
  assert.match(client, /FEISHU_APP_ID/);
  assert.match(client, /FEISHU_BITABLE_TABLE_ID/);
  assert.match(client, /'状态':\s*'待审核'/);

  const robots = readFileSync(resolve(root, 'src/pages/robots.txt.ts'), 'utf8');
  assert.match(robots, /tools-sitemap\.xml/);
  assert.match(robots, /tools\/catalog\.json/);

  const llmsZh = readFileSync(resolve(root, 'src/pages/llms.txt.ts'), 'utf8');
  const llmsEn = readFileSync(resolve(root, 'src/pages/en/llms.txt.ts'), 'utf8');
  assert.match(llmsZh, /\/api\/submit\//);
  assert.match(llmsZh, /\/tools\/catalog\.json/);
  assert.match(llmsEn, /\/api\/submit\//);
  assert.match(llmsEn, /\/tools\/catalog\.json/);
});

test('regression: multi-line differentiation, oversized notes, unclosed meta, Chinese waitlist, hung body timeout, URL safety, and category normalization', async () => {
  // 1. Multi-line differentiation does not leak line 2 into cleanNotes
  const multiEncoded = buildNotesWithMetadata({
    name: 'MultiLine',
    url: 'https://multi.dev',
    tagline: 'Test',
    category: 'coding',
    differentiation: '第一行差异说明\n第二行差异说明',
    notes: '这是真正的补充说明',
  });
  const multiParsed = extractNotesAndMetadata(multiEncoded);
  assert.equal(multiParsed.cleanNotes, '这是真正的补充说明');
  assert.equal(multiParsed.meta.differentiation, '第一行差异说明\n第二行差异说明');

  // 2. Oversized notes never truncate the structured metadata block
  const hugeEncoded = buildNotesWithMetadata({
    name: 'HugeNotes',
    url: 'https://huge.dev',
    repoUrl: 'https://github.com/org/huge',
    tagline: 'Test',
    category: 'coding',
    pricing: 'open_source',
    notes: 'A'.repeat(6000),
  });
  assert.ok(hugeEncoded.length <= 4800);
  const hugeParsed = extractNotesAndMetadata(hugeEncoded);
  assert.equal(hugeParsed.meta.repoUrl, 'https://github.com/org/huge');
  assert.equal(hugeParsed.meta.pricing, 'open_source');
  assert.equal(hugeParsed.cleanNotes?.includes('TSALON_META_V1'), false);

  // 3. Unclosed metadata marker is defensively stripped
  const brokenParsed = extractNotesAndMetadata('正常说明\n\n--- TSALON_META_V1 ---\n{"repoUrl":"https://broken');
  assert.equal(brokenParsed.cleanNotes, '正常说明');

  // 4. Chinese waitlist shell detection works without ASCII word-boundary bug
  const waitlistEnriched = await enrichToolSubmission(
    {
      name: 'SoonApp',
      url: 'https://soon.example.dev/',
      tagline: '新产品',
    },
    {
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      fetcher: async (_u, init) => {
        if (init?.method === 'HEAD') return new Response(null, { status: 404 });
        return new Response('<html><head><title>Soon</title></head><body><h1>敬请期待，预约内测中</h1></body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      },
    },
  );
  assert.equal(waitlistEnriched.website?.looksWaitlistOnly, true);
  assert.equal(waitlistEnriched.tier, 'C');

  // 5. Slowloris hung response body is cancelled by AbortController within timeoutMs
  const t0 = Date.now();
  const hungEnriched = await enrichToolSubmission(
    {
      name: 'HungSite',
      url: 'https://hung.example.dev/',
      tagline: 'Slow body',
      differentiation: 'Solid CLI tool with local workflow.',
    },
    {
      timeoutMs: 120,
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      fetcher: async (_u, init) => {
        if (init?.method === 'HEAD') return new Response(null, { status: 404 });
        const stream = new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
          },
        });
        return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/html' } });
      },
    },
  );
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 1000, `expected hung stream to abort quickly, took ${elapsed}ms`);
  assert.equal(hungEnriched.website?.alive, false);

  // 6. URL sanitizer blocks javascript: and normalizes bare domains
  assert.equal(sanitizeExternalHttpUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeExternalHttpUrl('data:text/html,hi'), undefined);
  assert.equal(sanitizeExternalHttpUrl('example.dev/docs'), 'https://example.dev/docs');

  // 7. Category normalizer maps Agent synonyms cleanly
  assert.equal(normalizeCategory('mcp-server'), 'agents');
  assert.equal(normalizeCategory('developer-cli'), 'coding');
  assert.equal(normalizeCategory('open-source-framework'), 'opensource');
  assert.equal(normalizeCategory('unknown-bucket'), 'other');
});
