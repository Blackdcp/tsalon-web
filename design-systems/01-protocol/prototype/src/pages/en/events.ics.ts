import type { APIRoute } from 'astro';
import { acceptsRegistrations } from '../../lib/event-display';
import { getCollection } from 'astro:content';
import { buildIcsCalendar } from '../../lib/events-feed';

export const GET: APIRoute = async ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const events = (await getCollection('eventsEn', ({ data }) => !data.draft))
    .filter((e) => acceptsRegistrations(e.data))
    .sort((a, b) => a.data.startDate.getTime() - b.data.startDate.getTime());
  const ics = buildIcsCalendar(events, 'en', origin);
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="tsalon-events-en.ics"',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
