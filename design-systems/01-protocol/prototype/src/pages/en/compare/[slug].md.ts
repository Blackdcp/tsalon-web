import type { APIRoute, GetStaticPaths } from 'astro';
import { COMPARISONS, type ComparisonEntry } from '../../../data/comparisons';
import { renderComparisonMarkdown } from '../../../lib/geo-markdown';

export const prerender = true;

export const getStaticPaths: GetStaticPaths = () =>
  COMPARISONS.map((entry) => ({ params: { slug: entry.slug }, props: { entry } }));

export const GET: APIRoute = ({ props, site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const entry = props.entry as ComparisonEntry;
  return new Response(renderComparisonMarkdown(entry, 'en', origin), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
