import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { buildEventsJsonPayload } from '../lib/events-feed';

export const GET: APIRoute = async ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const events = await getCollection('events', ({ data }) => !data.draft);
  const payload = buildEventsJsonPayload(events, 'zh', origin);
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
