import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import { renderArticleMarkdown } from '../../../lib/geo-markdown';

export const prerender = true;

export const getStaticPaths: GetStaticPaths = async () => {
  const articles = await getCollection('articlesEn', ({ data }) => !data.draft && !data.seo.noindex);
  return articles.map((article) => ({ params: { id: article.id }, props: { article } }));
};

export const GET: APIRoute = ({ props, site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const article = props.article as CollectionEntry<'articlesEn'>;
  return new Response(renderArticleMarkdown(article, 'en', origin), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
