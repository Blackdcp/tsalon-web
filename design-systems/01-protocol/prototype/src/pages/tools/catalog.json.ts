import type { APIRoute } from 'astro';
import { BUILTIN_TOOLS } from '../../lib/community';
import { fetchApprovedCommunityTools } from '../../lib/feishu-bitable';

export const prerender = false;

const ORIGIN = 'https://www.tsalon.tech';

export const GET: APIRoute = async () => {
  const communityTools = await fetchApprovedCommunityTools();
  const payload = {
    name: 'T Salon Developer Tools Catalog',
    origin: ORIGIN,
    updatedAt: new Date().toISOString(),
    submitEndpoint: `${ORIGIN}/api/submit/`,
    submitSchemaEndpoint: `${ORIGIN}/api/submit/`,
    builtinTools: BUILTIN_TOOLS.map((tool) => ({
      nameZh: tool.nameZh,
      nameEn: tool.nameEn,
      descZh: tool.descZh,
      descEn: tool.descEn,
      urlZh: `${ORIGIN}${tool.path}`,
      urlEn: `${ORIGIN}/en${tool.path}`,
      featured: Boolean(tool.featured),
    })),
    communityTools: communityTools.map((tool) => ({
      slug: tool.slug,
      name: tool.name,
      url: tool.url,
      repoUrl: tool.repoUrl ?? null,
      tagline: tool.tagline,
      taglineEn: tool.taglineEn ?? null,
      category: tool.category,
      pricing: tool.pricing ?? null,
      alternatives: tool.alternatives ?? [],
      differentiation: tool.differentiation ?? null,
      platforms: tool.platforms ?? [],
      installCommand: tool.installCommand ?? null,
      mcpEndpoint: tool.mcpEndpoint ?? null,
      githubStars: tool.githubStars ?? null,
      license: tool.license ?? null,
      language: tool.language ?? null,
      editorialNote: tool.editorialNote ?? null,
      editorialNoteEn: tool.editorialNoteEn ?? null,
      featured: Boolean(tool.featured),
      publishedAt: tool.publishedAt ?? null,
      profileUrlZh: `${ORIGIN}/tools/${tool.slug}/`,
      profileUrlEn: `${ORIGIN}/en/tools/${tool.slug}/`,
    })),
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
      'Vercel-CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
};
