import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { domainForArticle, TALK_NOTE_SLUGS } from '../src/lib/community.ts';
import { resolveArticleCover, resolveEventCover, sessionGuests } from '../src/lib/covers.ts';

function collection(name) {
  const dir = 'src/content/' + name;
  return new Map(readdirSync(dir).filter(f => /\.mdx?$/.test(f)).map(file => [
    file.replace(/\.mdx?$/, ''), parse(readFileSync(dir + '/' + file, 'utf8').split(/^---\s*$/m)[1]),
  ]));
}

test('both editions agree on domains, and covers resolve to local media', () => {
  const domains = new Map();
  for (const name of ['articles', 'articles-en']) {
    for (const [id, data] of collection(name)) {
      const domain = domainForArticle(data.topics, data.title, id);
      if (domains.has(id)) assert.equal(domain, domains.get(id), id);
      domains.set(id, domain);
      const media = resolveArticleCover(id, data);
      if (data.cover.startsWith('/images/covers/')) assert.equal(media.kind, 'concept');
      for (const src of [media.src, media.texture, ...(media.portraits ?? [])].filter(Boolean)) {
        assert.ok(existsSync('public' + src.split('?')[0]), src);
        assert.doesNotMatch(src, /\/talks\/tchat-|\/events\/hdx-/);
      }
    }
  }
  assert.equal(domains.get('tchat-daiming-llvm-learning-recap'), 'apple');
  assert.equal(domainForArticle([], 'Dai Ming on LLVM'), 'apple');
});

test('article and session portraits agree for every T Chat, including panels', () => {
  TALK_NOTE_SLUGS.forEach((slug, i) => {
    const id = 'tchat-' + (i + 1);
    const talk = resolveEventCover(id, {});
    assert.equal(talk.kind, 'portrait', id);
    assert.ok(talk.portraits.length);
    for (const ref of [id, { id }]) {
      const article = resolveArticleCover('tchat-' + slug + '-recap', { relatedTalks: [ref] });
      assert.deepEqual(article.portraits, talk.portraits);
    }
  });
  assert.equal(sessionGuests('hdx-7870619038900').length, 4);
  assert.ok(sessionGuests('hdx-8699104705200').some(p => p.nameEn === 'Lencx'));
  assert.equal(new Set(['jake-lin-compose-mvi', 'wang-yu-rendering-engine', 'zhang-tao-android-coroutines']
    .map(s => resolveArticleCover('shanghai-' + s + '-recap', { relatedRecordings: ['shanghai-mobile-practices'] }).src)).size, 3);
});

test('wordless assets take precedence and dated posters remain archived', () => {
  const articles = collection('articles');
  for (const id of ['doubao-work-vs-raccoon-ppt-evaluation', 'workbuddy-enterprise-pricing-and-alternatives-comparison', 'qwenwork-vs-raccoon-excel-analysis-evaluation']) {
    const data = articles.get(id);
    assert.equal(resolveArticleCover(id, data).kind, 'concept');
    assert.equal(resolveEventCover(id, data).kind, 'concept');
  }
  for (const name of ['events', 'events-en']) {
    const events = collection(name);
    for (const id of ['hdx-2873441823200', 'hdx-4876922233100']) {
      const data = events.get(id);
      assert.ok(existsSync('public' + data.originalPoster));
      assert.notEqual(resolveEventCover(id, data).src, data.originalPoster);
    }
  }
  const seeds = Array.from({ length: 6 }, (_, i) => resolveArticleCover('wwdc22-day' + i + '-recap', {}).seed);
  assert.equal(new Set(seeds).size, seeds.length);
});
