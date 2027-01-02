import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MODEL_DEPRECATIONS,
  renderDeprecationsIndexMarkdown,
  renderMigrationMarkdown,
} from '../src/data/model-deprecations.ts';

const hasHan = (s) => /\p{Script=Han}/u.test(s);

test('MODEL_DEPRECATIONS has unique slugs, valid ISO dates, clean titles, and zero CJK in English fields', () => {
  assert.ok(MODEL_DEPRECATIONS.length >= 10, `Expected >= 10 entries, got ${MODEL_DEPRECATIONS.length}`);
  const slugs = new Set();
  for (const item of MODEL_DEPRECATIONS) {
    assert.match(item.slug, /^[a-z0-9-]+$/);
    assert.ok(!slugs.has(item.slug), `Duplicate slug: ${item.slug}`);
    slugs.add(item.slug);
    assert.match(item.shutdownDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(item.deprecatedDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(item.legacyIds.length >= 1);
    assert.ok(item.replacementId.length > 0);
    assert.ok(!/[。.]$/.test(item.nameZh), `nameZh ends with period: ${item.slug}`);
    assert.ok(!/[。.]$/.test(item.nameEn), `nameEn ends with period: ${item.slug}`);
    assert.ok(!/[。.]$/.test(item.nameJa), `nameJa ends with period: ${item.slug}`);

    for (const enField of [
      item.platformEn,
      item.nameEn,
      item.shutdownTimezoneNoteEn,
      item.pricingBasisNoteEn,
      item.costDeltaEn,
      item.directVerdictEn,
      ...item.breakingChangesEn,
      ...item.faqEn.flatMap((f) => [f.q, f.a]),
    ]) {
      assert.equal(hasHan(enField), false, `CJK leaked into English field for ${item.slug}: ${enField}`);
    }
  }
});

test('Markdown GEO twin renderers output clean non-empty markdown with zero CJK in English output', () => {
  const idxZh = renderDeprecationsIndexMarkdown('zh');
  const idxEn = renderDeprecationsIndexMarkdown('en');
  assert.ok(idxZh.includes('gpt-4o'));
  assert.ok(idxEn.includes('gpt-4o'));
  assert.equal(hasHan(idxEn), false, 'English deprecation index markdown contains CJK');

  for (const item of MODEL_DEPRECATIONS) {
    const mdEn = renderMigrationMarkdown(item, 'en');
    assert.equal(hasHan(mdEn), false, `English migration markdown contains CJK for ${item.slug}`);
  }
});
