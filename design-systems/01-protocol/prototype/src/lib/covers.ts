const photos: Record<string, string> = {
  'shenzhen-frontend-challenges': '/images/news/shenzhen-frontend-recap-01.jpg',
  'shenzhen-lu-yining-frontend-monitoring-recap': '/images/news/shenzhen-frontend-recap-02.jpg',
  'shenzhen-cui-minghui-mpflutter-recap': '/images/news/shenzhen-frontend-recap-03.jpg',
  'shenzhen-zhang-zeya-engineering-recap': '/images/news/shenzhen-frontend-recap-04.jpg',
  'shenzhen-guo-shuyu-flutter-web-recap': '/images/news/shenzhen-frontend-recap-01.jpg',
  'shenzhen-fan-wenjie-webpack-performance-recap': '/images/news/shenzhen-frontend-recap-06.jpg',
  'shanghai-jake-lin-compose-mvi-recap': '/images/gallery/gallery-4.jpeg',
  'shanghai-wang-yu-rendering-engine-recap': '/images/gallery/gallery-4.jpeg',
  'shanghai-zhang-tao-android-coroutines-recap': '/images/gallery/gallery-4.jpeg',
  'shanghai-mobile-practices': '/images/gallery/gallery-4.jpeg',
};

const paintings = ['events-teal-coral', 'writing-cobalt', 'tchat-ochre', 'topics-amethyst'];
export type Cover = { kind: 'original' | 'photo' | 'texture'; src: string; position?: number };

function resolveCover(id: string, data: { cover?: string | null }): Cover {
  const src = data.cover?.trim();
  if (src && !/^(?:[a-z]+:|\/\/)/i.test(src) && src !== '/images/default-cover.svg' && src !== '/images/share-logo.jpg') {
    return { kind: 'original', src };
  }
  if (photos[id]) return { kind: 'photo', src: photos[id] };

  let seed = 2166136261;
  for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
  const painting = paintings[(seed >>> 1) % paintings.length];
  return { kind: 'texture', src: `/images/studio/art-${painting}-sm.webp`, position: seed % 101 };
}

export { resolveCover as resolveArticleCover, resolveCover as resolveEventCover };
