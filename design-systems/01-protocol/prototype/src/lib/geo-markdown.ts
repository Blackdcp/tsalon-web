import type { CollectionEntry } from 'astro:content';
import type { ComparisonEntry } from '../data/comparisons';

const iso = (d?: Date) => (d ? d.toISOString().slice(0, 10) : '');

export function renderArticleMarkdown(
  article: CollectionEntry<'articles'> | CollectionEntry<'articlesEn'>,
  locale: 'zh' | 'en',
  origin = 'https://www.tsalon.tech',
): string {
  const en = locale === 'en';
  const prefix = en ? '/en' : '';
  const canonicalUrl = `${origin}${prefix}/articles/${article.id}/`;
  const pub = iso(article.data.publishedAt);
  const upd = iso(article.data.updatedAt) || pub;
  const lines: string[] = [
    `# ${article.data.title}`,
    '',
    `- ${en ? 'Canonical URL' : '原文网址'}: ${canonicalUrl}`,
    `- ${en ? 'Published' : '发布日期'}: ${pub}`,
    ...(upd !== pub ? [`- ${en ? 'Updated' : '最后更新'}: ${upd}`] : []),
    `- ${en ? 'Topics' : '技术标签'}: ${article.data.topics.join(', ')}`,
    `- ${en ? 'Publisher' : '出品社区'}: T Salon (${origin}${prefix}/)`,
    '',
    `> ${article.data.summary}`,
    '',
  ];

  if (article.data.tldr?.length) {
    lines.push(en ? '## Key Takeaways (TL;DR)' : '## 核心要点（TL;DR）', '');
    for (const item of article.data.tldr) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  if (article.body) {
    lines.push(article.body.trim(), '');
  }

  if (article.data.faq?.length) {
    lines.push(en ? '## Frequently Asked Questions' : '## 常见问题（FAQ）', '');
    for (const f of article.data.faq) {
      lines.push(`### ${f.question}`, '', f.answer, '');
    }
  }

  if (article.data.citations?.length) {
    lines.push(en ? '## Verified Primary Sources & Citations' : '## 参考信源与核验出处', '');
    for (const c of article.data.citations) {
      lines.push(`- [${c.label}](${c.url})`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function renderComparisonMarkdown(
  entry: ComparisonEntry,
  locale: 'zh' | 'en',
  origin = 'https://www.tsalon.tech',
): string {
  const en = locale === 'en';
  const prefix = en ? '/en' : '';
  const canonicalUrl = `${origin}${prefix}/compare/${entry.slug}/`;
  const title = en ? entry.titleEn : entry.titleZh;
  const desc = en ? entry.descEn : entry.descZh;
  const verdict = en ? entry.directVerdictEn : entry.directVerdictZh;
  const cols = en ? entry.columnsEn : entry.columnsZh;
  const choices = en ? entry.whenToChooseEn : entry.whenToChooseZh;
  const faqs = en ? entry.faqEn : entry.faqZh;
  const deepDives = en ? entry.deepDiveEn : entry.deepDiveZh;
  const citations = entry.citations ?? [];

  const escCell = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const lines: string[] = [
    `# ${title}`,
    '',
    `- ${en ? 'Canonical URL' : '原文网址'}: ${canonicalUrl}`,
    `- ${en ? 'Published' : '发布日期'}: ${entry.publishedAt ?? '2026-11-18'}`,
    `- ${en ? 'Updated' : '最后更新'}: ${entry.updatedAt ?? '2026-12-26'}`,
    `- ${en ? 'Interactive Tool' : '配套实算工具'}: [${en ? entry.toolLabelEn : entry.toolLabelZh}](${origin}${en ? entry.toolPathEn : entry.toolPathZh})`,
    '',
    `> ${desc}`,
    '',
    en ? '## Direct Verdict (TL;DR)' : '## 一句话选型结论（TL;DR）',
    '',
    verdict,
    '',
    en ? '## Side-by-Side Parameter & Quota Matrix' : '## 核心参数与配额机制横向对比表',
    '',
    `| ${cols.map(escCell).join(' | ')} |`,
    `| ${cols.map(() => '---').join(' | ')} |`,
    ...entry.rows.map((r) => {
      const dim = en ? r.dimensionEn : r.dimensionZh;
      const vals = en ? r.valuesEn : r.valuesZh;
      return `| **${escCell(dim)}** | ${vals.map(escCell).join(' | ')} |`;
    }),
    '',
  ];

  if (deepDives?.length) {
    lines.push(en ? '## Deep Engineering Analysis' : '## 工程机制深度拆解', '');
    for (const sec of deepDives) {
      lines.push(`### ${sec.heading}`, '');
      for (const p of sec.paragraphs) {
        lines.push(p, '');
      }
    }
  }

  lines.push(en ? '## Decision Guide: When to Choose Which' : '## 按工程场景对号入座', '');
  for (const c of choices) {
    lines.push(`- **${c.option}**: ${c.reason}`);
  }
  lines.push('');

  if (faqs.length) {
    lines.push(en ? '## Frequently Asked Questions' : '## 常见选型与成本疑问（FAQ）', '');
    for (const f of faqs) {
      lines.push(`### ${f.q}`, '', f.a, '');
    }
  }

  if (citations.length) {
    lines.push(en ? '## Verified Primary Sources & Citations' : '## 官方信源与核验出处', '');
    for (const c of citations) {
      lines.push(`- [${en ? c.labelEn : c.labelZh}](${en ? (c.urlEn ?? c.url) : c.url})`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
