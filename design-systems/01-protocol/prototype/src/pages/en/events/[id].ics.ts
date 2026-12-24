import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import { buildIcsCalendar } from '../../../lib/events-feed';

export const getStaticPaths: GetStaticPaths = async () => {
  const events = await getCollection('eventsEn', ({ data }) => !data.draft);
  return events.map((event) => ({ params: { id: event.id }, props: { event } }));
};

export const GET: APIRoute = ({ props, site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const event = props.event as CollectionEntry<'eventsEn'>;
  return new Response(buildIcsCalendar([event], 'en', origin, event.data.title), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${event.id}.ics"`,
      'Access-Control-Allow-Origin': '*',
    },
  });
};
