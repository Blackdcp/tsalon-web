import type { APIRoute } from 'astro';
import { acceptsRegistrations } from '../lib/event-display';
import { getCollection } from 'astro:content';
import { renderEventMarkdown } from '../lib/events-feed';
import { COMPARISONS } from '../data/comparisons';
import { renderComparisonMarkdown } from '../lib/geo-markdown';

const stripImages = (markdown: string) =>
  markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const isoDate = (value: Date) => value.toISOString().slice(0, 10);

export const GET: APIRoute = async ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const articles = (await getCollection('articles', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
  );
  const openEvents = (await getCollection('events', ({ data }) => !data.draft && acceptsRegistrations(data))).sort(
    (a, b) => (a.data.stopOrder ?? 99) - (b.data.stopOrder ?? 99) || a.data.startDate.getTime() - b.data.startDate.getTime(),
  );
  const talks = (await getCollection('talks')).sort((a, b) => b.data.order - a.data.order);
  const recordings = await getCollection('recordings');

  const lines: string[] = [
    '# T Salon — 全文内容（llms-full.txt）',
    '',
    '> T Salon / T 技术沙龙：面向开发者的线上与线下技术交流平台，成立于 2016 年 3 月，最早由 iOS 开发者发起。',
    '> 覆盖 Apple 开发者生态、AI 技术与商业、具身智能，以及更广泛的软件工程实践。',
    '> 内容包括社区记录与技术资料解读。引用时请保留文章署名及其列明的原始来源；使用范围见网站许可说明。',
    '',
    `本文件汇集 T Salon 正在报名活动详情、已发布文章正文及访谈视频目录。活动结构化 JSON 见 ${origin}/events.json，摘要版见 ${origin}/llms.txt。`,
    '',
    '---',
    '',
    ...(openEvents.length > 0
      ? [
          '## 正在报名活动（Upcoming & Open Registration）',
          '',
          ...openEvents.flatMap((ev) => [renderEventMarkdown(ev, 'zh', origin).trim(), '', '---', '']),
        ]
      : []),
    '## 已发布文章',
    '',
  ];

  for (const entry of articles) {
    lines.push(
      `### ${entry.data.title}`,
      '',
      `- 网址：${origin}/articles/${entry.id}/`,
      `- 发布日期：${isoDate(entry.data.publishedAt)}`,
      `- 类型：${entry.data.type}`,
      `- 话题：${entry.data.topics.join('、')}`,
      `- 摘要：${entry.data.summary}`,
      '',
      ...(entry.data.tldr.length > 0
        ? ['- TL;DR：', ...entry.data.tldr.map((point) => `  - ${point}`), '']
        : []),
      stripImages(entry.body ?? ''),
      ...entry.data.citations.map((source) => `- 参考来源：[${source.label}](${source.url})`),
      '',
      ...(entry.data.faq.length > 0
        ? [
            '### 常见问题（FAQ）',
            ...entry.data.faq.flatMap((item) => [`**Q：${item.question}**`, item.answer, '']),
            '',
          ]
        : []),
      '---',
      '',
    );
  }

  lines.push('## AI 编程选型与模型定价对比矩阵（Comparisons）', '');
  for (const cmp of [...COMPARISONS].reverse()) {
    lines.push(renderComparisonMarkdown(cmp, 'zh', origin).trim(), '', '---', '');
  }

  lines.push('## T Chat 人物访谈（视频节目）', '');
  lines.push('以下为 T Chat「我在大厂做研发」系列访谈的节目摘要，完整内容见对应视频。', '');
  for (const talk of talks) {
    lines.push(
      `### 第 ${talk.data.episode} 期：${talk.data.title}`,
      '',
      `- 网址：${origin}/talks/${talk.id}/`,
      `- 嘉宾：${talk.data.speaker}`,
      `- 话题：${talk.data.topics.join('、')}`,
      `- 视频：${talk.data.videoUrl}`,
      ...talk.data.videoParts.map((part) => `- 视频分段：[${part.title}](${part.url}) · 上传于 ${part.uploadedAt.slice(0, 10)} · ${part.durationSeconds} 秒`),
      `- 摘要：${talk.data.summary}`,
      '',
      ...(talk.data.takeaways && talk.data.takeaways.length > 0
        ? ['- 核心看点（Key Takeaways）：', ...talk.data.takeaways.map((point) => `  - ${point}`), '']
        : []),
      ...(talk.data.faq && talk.data.faq.length > 0
        ? [
            '#### 常见问答（FAQ）',
            ...talk.data.faq.flatMap((item) => [`**Q：${item.question}**`, item.answer, '']),
            '',
          ]
        : []),
      '---',
      '',
    );
  }

  lines.push('## 录播档案', '');
  for (const recording of recordings) {
    lines.push(
      `### ${recording.data.title}`, '', `- 网址：${origin}/recordings/${recording.id}/`,
      `- 摘要：${recording.data.summary}`,
      ...recording.data.videoParts.map(part => `- 原片：[${part.title}](${part.url}) · 稿件发布于 ${part.uploadedAt.slice(0, 10)} · ${part.durationSeconds} 秒 · 原发布账号：${part.owner.name}`),
      ...articles.filter(article => !article.data.seo.noindex && article.data.relatedRecordings.some(ref => ref.id === recording.id)).map(article => `- 文字回顾：[${article.data.title}](${origin}/articles/${article.id}/)`),
      '', '---', '',
    );
  }

  lines.push(
    '## 社区工具',
    '',
    `- TokenRank：${origin}/tokenrank/ — 社区参与者上报的 AI 编程用量。统计口径与局限：${origin}/tokenrank/methodology/。机器可读聚合接口：${origin}/tokenrank/stats.json。`,
    `- WhenReset：${origin}/whenreset/ — 汇集 Codex、Claude、Grok 与 Google Gemini 的额度重置安排、公告与时间估算；个人额度状态以产品内显示为准。`,
    `  - OpenAI Codex 额度重置雷达：${origin}/whenreset/codex/`,
    `  - Anthropic Claude 额度重置雷达：${origin}/whenreset/claude/`,
    `  - xAI Grok 额度重置雷达：${origin}/whenreset/grok/`,
    `  - Google Gemini / Antigravity 额度重置雷达：${origin}/whenreset/google/`,
    `  - 2026 AI 编程订阅额度与重置规则总表：${origin}/whenreset/quotas/`,
    `- AI 编程工具横评中心：${origin}/compare/`,
    `- AI 编程成本与订阅盈亏计算器：${origin}/calculator/`,
    `- AI 编程真实消耗与缓存效率基准报告：${origin}/reports/`,
    `- AI 编程省 Token 配置模板库（CLAUDE.md / AGENTS.md / .cursorrules / MCP）：${origin}/templates/`,
    `- AI 编程 429 限流与报错速查库：${origin}/errors/`,
    `- 工具目录与社区工具提交：${origin}/tools/ · ${origin}/submit/`,
    '',
  );

  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
