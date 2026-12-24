import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import { renderEventMarkdown } from '../../../lib/events-feed';

export const getStaticPaths: GetStaticPaths = async () => {
  const events = await getCollection('eventsEn', ({ data }) => !data.draft);
  return events.map((event) => ({ params: { id: event.id }, props: { event } }));
};

export const GET: APIRoute = ({ props, site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const event = props.event as CollectionEntry<'eventsEn'>;
  return new Response(renderEventMarkdown(event, 'en', origin), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
