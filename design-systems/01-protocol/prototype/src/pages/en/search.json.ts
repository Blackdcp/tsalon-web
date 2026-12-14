import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { BUILTIN_TOOLS, RECORDING_SUMMARIES_EN, RECORDING_TITLES_EN, SPEAKERS } from '../../lib/community';
import { archiveEn, talkSpeakerEn, talkTitleEn } from '../../data/en';

export const GET: APIRoute = async () => {
  const articles = await getCollection('articlesEn', ({ data }) => !data.draft && !data.seo.noindex);
  const events = await getCollection('eventsEn', ({ data }) => !data.draft);
  const archive = await getCollection('activityArchive');
  const talks = await getCollection('talks');
  const recordings = await getCollection('recordings');

  const items = [
    ...articles.map((a) => ({
      url: `/en/articles/${a.id}/`,
      title: a.data.title,
      description: a.data.summary,
      keywords: a.data.topics.join(' '),
    })),
    ...events.map((e) => ({
      url: `/en/events/${e.id}/`,
      title: e.data.title,
      description: e.data.summary,
      keywords: [e.data.city, ...e.data.topics].filter(Boolean).join(' '),
    })),
    ...archive.map((e) => {
      const tr = archiveEn[e.id];
      return {
        url: `/en/events/archive/${e.id}/`,
        title: tr?.title ?? e.id,
        description: tr?.summary ?? 'T Salon community archive event.',
        keywords: `${tr?.city ?? ''} salon archive`,
      };
    }),
    ...talks.map((t) => ({
      url: `/en/talks/${t.id}/`,
      title: `T Chat #${t.data.episode}: ${talkTitleEn[t.id] ?? t.id}`,
      description: `Engineering talk and interview with ${talkSpeakerEn[t.id] ?? 'T Salon guest'}.`,
      keywords: `${talkSpeakerEn[t.id] ?? ''} T Chat interview`,
    })),
    ...recordings.map((r) => ({
      url: `/en/recordings/${r.id}/`,
      title: RECORDING_TITLES_EN[r.id] ?? r.id,
      description: RECORDING_SUMMARIES_EN[r.id] ?? 'T Salon session recording archive.',
      keywords: 'recording video archive',
    })),
    ...SPEAKERS.map((p) => ({
      url: `/en/people/${p.slug}/`,
      title: `${p.en} · ${p.roleEn}`,
      description: `${p.en} — ${p.roleEn}`,
      keywords: `${p.en} ${p.roleEn}`,
    })),
    ...BUILTIN_TOOLS.map((tool) => ({
      url: `/en${tool.path}`,
      title: tool.nameEn,
      description: tool.descEn,
      keywords: tool.nameEn,
    })),
    { url: '/en/tools/', title: 'Tools directory', description: 'Practical developer tools from the T Salon community', keywords: 'tools directory' },
    { url: '/en/submit/', title: 'Submit a tool', description: 'Submit a developer tool to the T Salon community directory', keywords: 'submit tool' },
    { url: '/en/about/', title: 'About T Salon', description: 'An independent developer community since 2016 across five cities', keywords: 'about co-founders story' },
  ];

  return new Response(JSON.stringify(items), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
