import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { BUILTIN_TOOLS, SPEAKERS } from '../lib/community';

export const GET: APIRoute = async () => {
  const articles = await getCollection('articles', ({ data }) => !data.draft && !data.seo.noindex);
  const events = await getCollection('events', ({ data }) => !data.draft);
  const archive = await getCollection('activityArchive');
  const talks = await getCollection('talks');
  const recordings = await getCollection('recordings');

  const items = [
    ...articles.map((a) => ({
      url: `/articles/${a.id}/`,
      title: a.data.title,
      description: a.data.summary,
      keywords: a.data.topics.join(' '),
    })),
    ...events.map((e) => ({
      url: `/events/${e.id}/`,
      title: e.data.title,
      description: e.data.summary,
      keywords: [e.data.city, ...e.data.topics].filter(Boolean).join(' '),
    })),
    ...archive.map((e) => ({
      url: `/events/archive/${e.id}/`,
      title: e.data.title,
      description: e.data.summary,
      keywords: `${e.data.city} 线下沙龙`,
    })),
    ...talks.map((t) => ({
      url: `/talks/${t.id}/`,
      title: `T Chat 第 ${t.data.episode} 期：${t.data.title}`,
      description: t.data.summary,
      keywords: `${t.data.speaker} ${t.data.topics.join(' ')}`,
    })),
    ...recordings.map((r) => ({
      url: `/recordings/${r.id}/`,
      title: r.data.title,
      description: r.data.summary,
      keywords: [...r.data.guests, ...r.data.topics].join(' '),
    })),
    ...SPEAKERS.map((p) => ({
      url: `/people/${p.slug}/`,
      title: `${p.zh} · ${p.roleZh}`,
      description: `${p.zh} (${p.en}) — ${p.roleZh}`,
      keywords: `${p.zh} ${p.en} ${p.roleZh}`,
    })),
    ...BUILTIN_TOOLS.map((tool) => ({
      url: tool.path,
      title: tool.nameZh,
      description: tool.descZh,
      keywords: `${tool.nameZh} ${tool.nameEn}`,
    })),
    { url: '/tools/', title: '工具目录', description: '社区与同行开发者做的实用小工具', keywords: '工具 tools' },
    { url: '/submit/', title: '提交你的工具', description: '向 T Salon 社区免费提交开发者工具', keywords: '提交工具 submit' },
    { url: '/about/', title: '关于 T Salon', description: '2016 年始于苹果开发者社区，十年五城', keywords: '关于 发起人 十年' },
  ];

  return new Response(JSON.stringify(items), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
