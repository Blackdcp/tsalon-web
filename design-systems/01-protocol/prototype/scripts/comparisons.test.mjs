import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPARISONS } from '../src/data/comparisons.ts';
import { renderComparisonMarkdown } from '../src/lib/geo-markdown.ts';
import { computeMonthlyBreakdown } from '../src/lib/cost-calculator.mjs';

const hasCjk = (s) => /[\u4e00-\u9fff]/.test(s);
const hasRawMd = (s) => /\*\*|`/.test(s);

test('COMPARISONS contains at least 5 unique entries', () => {
  assert.ok(Array.isArray(COMPARISONS));
  assert.ok(COMPARISONS.length >= 5, `Expected >= 5 comparisons, got ${COMPARISONS.length}`);
  const slugs = new Set(COMPARISONS.map((c) => c.slug));
  assert.equal(slugs.size, COMPARISONS.length, 'Duplicate slugs found in COMPARISONS');
});

test('all COMPARISONS entries have consistent bilingual columns, rows, clean headings, zero raw markdown in plain text, and zero CJK in English fields', () => {
  for (const item of COMPARISONS) {
    assert.ok(item.slug && /^[a-z0-9-]+$/.test(item.slug), `Invalid slug: ${item.slug}`);
    assert.ok(item.titleZh && !/[。.？?！!：:]$/.test(item.titleZh), `titleZh ends with punctuation: ${item.slug}`);
    assert.ok(item.titleEn && !/[。.？?！!：:]$/.test(item.titleEn), `titleEn ends with punctuation: ${item.slug}`);
    assert.equal(item.columnsZh.length, item.columnsEn.length, `Column count mismatch for ${item.slug}`);
    assert.ok(item.rows.length >= 4, `Need >= 4 rows for ${item.slug}`);
    for (const row of item.rows) {
      assert.equal(
        row.valuesZh.length,
        item.columnsZh.length - 1,
        `valuesZh length mismatch in ${item.slug} row "${row.dimensionEn}"`
      );
      assert.equal(
        row.valuesEn.length,
        item.columnsEn.length - 1,
        `valuesEn length mismatch in ${item.slug} row "${row.dimensionEn}"`
      );
      assert.equal(hasCjk(row.dimensionEn), false, `CJK in dimensionEn: ${item.slug}`);
      for (const valEn of row.valuesEn) {
        assert.equal(hasCjk(valEn), false, `CJK in valuesEn: ${item.slug}`);
        assert.equal(hasRawMd(valEn), false, `Raw markdown in valuesEn: ${item.slug}`);
      }
      for (const valZh of row.valuesZh) {
        assert.equal(hasRawMd(valZh), false, `Raw markdown in valuesZh: ${item.slug}`);
      }
    }
    assert.ok(item.whenToChooseZh.length >= 2 && item.whenToChooseEn.length >= 2, `Need >= 2 scenarios for ${item.slug}`);
    assert.ok(item.faqZh.length >= 1 && item.faqEn.length >= 1, `Need >= 1 FAQ for ${item.slug}`);
    assert.equal(hasCjk(item.titleEn), false, `CJK in titleEn: ${item.slug}`);
    assert.equal(hasCjk(item.descEn), false, `CJK in descEn: ${item.slug}`);
    assert.equal(hasCjk(item.directVerdictEn), false, `CJK in directVerdictEn: ${item.slug}`);
    assert.equal(hasRawMd(item.directVerdictEn), false, `Raw markdown in directVerdictEn: ${item.slug}`);
    assert.equal(hasRawMd(item.directVerdictZh), false, `Raw markdown in directVerdictZh: ${item.slug}`);

    for (const f of item.faqEn) {
      assert.equal(hasCjk(f.q) || hasCjk(f.a), false, `CJK in faqEn: ${item.slug}`);
      assert.equal(hasRawMd(f.q) || hasRawMd(f.a), false, `Raw markdown in faqEn: ${item.slug}`);
    }

    if (item.deepDiveEn) {
      for (const d of item.deepDiveEn) {
        assert.equal(/[。.？?！!：:]$/.test(d.heading), false, `Trailing punctuation on deepDiveEn heading: ${d.heading}`);
        assert.equal(hasCjk(d.heading), false, `CJK in deepDiveEn heading: ${item.slug}`);
        assert.equal(hasRawMd(d.heading), false, `Raw markdown in deepDiveEn heading: ${item.slug}`);
        for (const p of d.paragraphs) {
          assert.equal(hasCjk(p), false, `CJK in deepDiveEn paragraph: ${item.slug}`);
          assert.equal(hasRawMd(p), false, `Raw markdown in deepDiveEn paragraph: ${item.slug}`);
        }
      }
    }
    if (item.deepDiveZh) {
      for (const d of item.deepDiveZh) {
        assert.equal(/[。.？?！!：:]$/.test(d.heading), false, `Trailing punctuation on deepDiveZh heading: ${d.heading}`);
        assert.equal(hasRawMd(d.heading), false, `Raw markdown in deepDiveZh heading: ${item.slug}`);
        for (const p of d.paragraphs) {
          assert.equal(hasRawMd(p), false, `Raw markdown in deepDiveZh paragraph: ${item.slug}`);
        }
      }
    }
    if (item.citations) {
      for (const c of item.citations) {
        assert.equal(hasCjk(c.labelEn), false, `CJK in citations.labelEn: ${item.slug}`);
        assert.ok(c.url.startsWith('https://'), `Citation URL must be https: ${c.url}`);
      }
    }
  }
});

test('claude-opus-5-6-vs-gpt-6-3-astra exact monthly math matches cost-calculator.mjs and GEO markdown twin renders cleanly', () => {
  const entry = COMPARISONS.find((c) => c.slug === 'claude-opus-5-6-vs-gpt-6-3-astra');
  assert.ok(entry, 'Missing claude-opus-5-6-vs-gpt-6-3-astra');

  const breakdown = computeMonthlyBreakdown({
    dailyMillions: 25,
    cacheRatePct: 85,
    outputRatePct: 2,
    activeDays: 22,
  });
  const byId = Object.fromEntries(breakdown.models.map((m) => [m.id, Number(m.totalCost.toFixed(2))]));

  assert.equal(byId['claude-opus-5-6'], 599.50);
  assert.equal(byId['claude-sonnet-5-6'], 299.75);
  assert.equal(byId['gpt-6.3-astra'], 1199.00);
  assert.equal(byId['gemini-helium'], 224.81);
  assert.equal(byId['deepseek-v4.1-flash-offpeak'], 18.73);

  // Verify >272k Astra full-request cliff: 71.5M * $16 + 467.5M * $0.80 + 11M * $60 = $2,178.00
  const astraCliff = Number((71.5 * 16 + 467.5 * 0.8 + 11 * 60).toFixed(2));
  assert.equal(astraCliff, 2178.00);

  const mdEn = renderComparisonMarkdown(entry, 'en', 'https://www.tsalon.tech');
  const mdZh = renderComparisonMarkdown(entry, 'zh', 'https://www.tsalon.tech');
  assert.equal(hasCjk(mdEn), false, 'English comparison .md twin must contain zero CJK');
  assert.ok(mdEn.includes('$599.50') && mdEn.includes('$2,178.00') && mdEn.includes('$224.81'));
  assert.ok(mdZh.includes('$599.50') && mdZh.includes('$2,178.00') && mdZh.includes('$224.81'));
  assert.ok(!mdEn.includes('$2,288') && !mdZh.includes('$2,288'), 'Stale $2,288 arithmetic error must never appear');
});
