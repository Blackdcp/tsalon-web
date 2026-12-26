import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { domainForArticle, sessionGuests, TALK_NOTE_SLUGS } from '../src/lib/community.ts';
import { resolveArticleCover, resolveEventCover } from '../src/lib/covers.ts';

function collection(name) {
  const dir = 'src/content/' + name;
  return new Map(readdirSync(dir).filter(f => /\.mdx?$/.test(f)).map(file => [
    file.replace(/\.mdx?$/, ''), parse(readFileSync(dir + '/' + file, 'utf8').split(/^---\s*$/m)[1]),
  ]));
}

const articles = [collection('articles'), collection('articles-en')];

test('both editions agree on domains and keep every original local cover', () => {
  const domains = new Map();
  for (const edition of articles) {
    for (const [id, data] of edition) {
      const domain = domainForArticle(data.topics, data.title, id);
      if (domains.has(id)) assert.equal(domain, domains.get(id), id);
      domains.set(id, domain);
      const media = resolveArticleCover(id, data);
      assert.ok(existsSync('public' + media.src), media.src);
      if (data.cover?.startsWith('/') && !['/images/default-cover.svg', '/images/share-logo.jpg'].includes(data.cover)) {
        assert.deepEqual(media, { kind: 'original', src: data.cover }, id);
      }
    }
  }
  assert.equal(domains.get('tchat-daiming-llvm-learning-recap'), 'apple');
  assert.equal(domainForArticle([], 'Dai Ming on LLVM'), 'apple');
});

test('events, archives and T Chat show their own posters in both editions', () => {
  for (const name of ['events', 'events-en']) {
    for (const [id, data] of collection(name)) {
      assert.deepEqual(resolveEventCover(id, data), { kind: 'original', src: data.cover }, id);
      assert.ok(existsSync('public' + data.cover), id);
    }
  }
  for (const list of ['activity-archive', 'talks']) {
    for (const row of JSON.parse(readFileSync('src/data/' + list + '.json', 'utf8'))) {
      assert.deepEqual(resolveEventCover(row.id, row), { kind: 'original', src: row.cover });
      assert.ok(existsSync('public' + row.cover), row.id);
      if (row.episode) {
        const slug = 'tchat-' + TALK_NOTE_SLUGS[row.episode - 1] + '-recap';
        for (const edition of articles) assert.equal(resolveArticleCover(slug, edition.get(slug)).src, row.cover);
      }
    }
  }
  assert.equal(sessionGuests('hdx-7870619038900').length, 4);
  assert.ok(sessionGuests('hdx-8699104705200').some(p => p.nameEn === 'Lencx'));
});

test('only missing covers use a matching photo or a deterministic plain texture', () => {
  const id = 'shenzhen-guo-shuyu-flutter-web-recap';
  const cover = '/images/talks/tchat-1.jpeg';
  assert.deepEqual(resolveArticleCover(id, { cover }), { kind: 'original', src: cover });
  for (const empty of ['', undefined, '/images/default-cover.svg', '/images/share-logo.jpg', 'https://i0.hdslb.com/example.jpg']) {
    assert.deepEqual(resolveArticleCover(id, { cover: empty }), { kind: 'photo', src: '/images/news/shenzhen-frontend-recap-01.jpg' });
    assert.equal(resolveEventCover('shanghai-mobile-practices', { cover: empty }).src, '/images/gallery/gallery-4.jpeg');
    const fallback = resolveArticleCover('wwdc22-day0-recap', { cover: empty });
    assert.equal(fallback.kind, 'texture');
    assert.match(fallback.src, /^\/images\/studio\/art-/);
    assert.deepEqual(fallback, resolveArticleCover('wwdc22-day0-recap', {}));
  }
});

test('article and event pages keep machine-readable alternatives out of the reading interface', () => {
  for (const name of ['ArticleDetailPage', 'EventDetailPage']) {
    const markup = readFileSync('src/components/' + name + '.astro', 'utf8');
    assert.match(markup, /type: 'text\/markdown'/);
    assert.doesNotMatch(markup, /wr-tldr|wr-copy|session-original-archive|session-jump-nav|session-extras|session-related/);
  }
  for (const name of ['ArticlesIndexPage', 'EventsHubPage']) {
    const markup = readFileSync('src/components/' + name + '.astro', 'utf8');
    assert.doesNotMatch(markup, /wr-edition-line|archive-heading|archive-stack|archive-invite/);
  }
});
