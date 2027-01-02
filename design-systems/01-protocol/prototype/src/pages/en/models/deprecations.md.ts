import type { APIRoute } from 'astro';
import { renderDeprecationsIndexMarkdown } from '../../../data/model-deprecations';

export const prerender = true;

export const GET: APIRoute = () =>
  new Response(renderDeprecationsIndexMarkdown('en'), {
    status: 200,
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
