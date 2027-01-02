import type { APIRoute } from 'astro';
import {
  MODEL_DEPRECATIONS,
  getDeprecationBySlug,
  renderMigrationMarkdown,
} from '../../../../data/model-deprecations';

export const prerender = true;

export function getStaticPaths() {
  return MODEL_DEPRECATIONS.map((item) => ({ params: { slug: item.slug } }));
}

export const GET: APIRoute = ({ params }) => {
  const item = getDeprecationBySlug(params.slug ?? '');
  if (!item) return new Response('Not found', { status: 404 });
  return new Response(renderMigrationMarkdown(item, 'en'), {
    status: 200,
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
