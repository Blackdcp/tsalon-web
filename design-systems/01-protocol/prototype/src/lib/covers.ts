import { SPEAKERS, TALK_NOTE_SLUGS, portraitSrc } from './community.ts';

interface Guest {
  nameZh: string;
  nameEn: string;
  avatar: string;
  slug?: string;
}

const guest = (nameZh: string, nameEn: string, avatar = ''): Guest => ({ nameZh, nameEn, avatar });

// Guests without a directory entry. The portraits come from the matching recording's
// chapter thumbnail or Q&A preview. Tom's slides do not show him, so use the neutral silhouette.
const lencx = guest('Lencx', 'Lencx', '/images/events/content/8699104705200-30964855459101310.jpg');
const guestsBySession: Record<string, Guest[]> = {
  'hdx-7870619038900': [guest('Rowan · FastGPT', 'Rowan · FastGPT')],
  'lencx-chatgpt-open-source': [lencx],
  'hdx-8699104705200': [lencx],
  'du-zhenqiang-tidb': [guest('杜振强', 'Du Zhenqiang', '/images/avatars/du-zhenqiang.webp')],
  'corki-remote-work-experience': [guest('Corki', 'Corki', '/images/avatars/corki.webp')],
  'guan-yijun-student-remote-work': [guest('关艺俊', 'Guan Yijun', '/images/avatars/guan-yijun.webp')],
  'jiang-haoqun-open-source-remote': [guest('蒋豪群', 'Jiang Haoqun', '/images/avatars/jiang-haoqun.webp')],
  'qi-wei-remote-collaboration': [guest('齐伟 Nick', 'Nick Qi', '/images/avatars/qi-wei.webp')],
  'tom-diverse-remote-team': [guest('Tom', 'Tom')],
  'shanghai-mobile-practices': [
    guest('张涛', 'Zhang Tao', '/images/avatars/zhang-tao-shanghai.webp'),
    guest('王宇', 'Wang Yu', '/images/avatars/wang-yu.webp'),
    guest('Jake Lin', 'Jake Lin', '/images/avatars/jake-lin.webp'),
  ],
  'shenzhen-frontend-challenges': [
    guest('卢依宁', 'Lu Yining', '/images/avatars/lu-yining.webp'),
    guest('郭树煜', 'Guo Shuyu', '/images/avatars/guo-shuyu.webp'),
  ],
};

export function sessionGuests(id: string, articleId = ''): Guest[] {
  const people = SPEAKERS.filter((p) => p.events.includes(id))
    .map((p) => ({ ...guest(p.zh, p.en, portraitSrc(p.crop)), slug: p.slug }));
  const guests = [...people, ...(guestsBySession[id] ?? [])];
  if (!articleId || guests.length < 2) return guests;
  const chapter = guests.filter((p) => {
    const key = p.slug ?? p.nameEn.toLowerCase().replaceAll(' ', '-');
    return articleId.includes(`-${key}-`);
  });
  return chapter.length ? chapter : guests;
}

const concepts = new Set([
  '/images/articles/doubao-work-vs-raccoon-ppt-evaluation-cover.jpg',
  '/images/articles/workbuddy-enterprise-pricing-and-alternatives-comparison-cover.jpg',
  '/images/articles/qwenwork-vs-raccoon-excel-analysis-evaluation-cover.png',
]);

const photos: Record<string, string> = {
  'shenzhen-frontend-challenges': '/images/news/shenzhen-frontend-recap-01.jpg',
  'shenzhen-lu-yining-frontend-monitoring-recap': '/images/news/shenzhen-frontend-recap-02.jpg',
  'shenzhen-cui-minghui-mpflutter-recap': '/images/news/shenzhen-frontend-recap-03.jpg',
  'shenzhen-zhang-zeya-engineering-recap': '/images/news/shenzhen-frontend-recap-04.jpg',
  'shenzhen-guo-shuyu-flutter-web-recap': '/images/news/shenzhen-frontend-recap-01.jpg',
  'shenzhen-fan-wenjie-webpack-performance-recap': '/images/news/shenzhen-frontend-recap-06.jpg',
  'shanghai-mobile-practices': '/images/gallery/gallery-4.jpeg',
};

const paintings = ['events-teal-coral', 'writing-cobalt', 'tchat-ochre', 'topics-amethyst'];
export type Cover =
  | { kind: 'concept' | 'photo'; src: string }
  | { kind: 'portrait' | 'editorial-motif'; src: string; seed: number; texture: string; portraits: string[] };

function resolveCover(id: string, cover: string, sessionId: string): Cover {
  if (cover.startsWith('/images/covers/') || concepts.has(cover)) return { kind: 'concept', src: cover };
  const photo = photos[id] ?? (/^\/images\/(gallery\/gallery-\d+|news\/shenzhen-frontend-recap-0[1-6])\./.test(cover) ? cover : undefined);
  if (photo) return { kind: 'photo', src: photo };

  // Keep the crop and composition stable across languages, ordering, and filters.
  let seed = 2166136261;
  for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
  const texture = `/images/studio/art-${paintings[(seed >>> 1) % paintings.length]}-sm.webp`;
  const guests = sessionGuests(sessionId, id);
  const portrait = guests.length === 1 || (guests.length === 2 && sessionId.startsWith('tchat-'));
  const portraits = portrait ? guests.map((p) => p.avatar).filter(Boolean) : [];
  return { kind: portrait ? 'portrait' : 'editorial-motif', src: portraits[0] || texture, texture, seed, portraits };
}

type Ref = string | { id: string };
interface ArticleMedia {
  cover?: string;
  relatedTalks?: Ref[];
  relatedRecordings?: Ref[];
  relatedEvents?: Ref[];
}

export function resolveArticleCover(id: string, data: ArticleMedia): Cover {
  const ref = data.relatedTalks?.[0] ?? data.relatedRecordings?.[0] ?? data.relatedEvents?.[0];
  const episode = TALK_NOTE_SLUGS.findIndex((name) => id === `tchat-${name}-recap`) + 1;
  const source = typeof ref === 'string' ? ref : ref?.id;
  return resolveCover(id, data.cover ?? '', source || (episode ? `tchat-${episode}` : id.replace(/-recap$/, '')));
}

export function resolveEventCover(id: string, data: { cover?: string }): Cover {
  return resolveCover(id, data.cover ?? '', id);
}
