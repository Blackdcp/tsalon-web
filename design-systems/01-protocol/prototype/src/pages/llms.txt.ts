import type { APIRoute } from 'astro';
import { acceptsRegistrations } from '../lib/event-display';
import { getCollection } from 'astro:content';
import topics from '../data/topics.json';
import { topicSlugFor } from '../lib/topics';
import { SPEAKERS } from '../lib/community';
import { fetchApprovedCommunityTools } from '../lib/feishu-bitable';
import { formatUtc8Iso } from '../lib/events-feed';

export const GET: APIRoute = async ({ site }) => {
  const origin = site?.origin ?? 'https://www.tsalon.tech';
  const series = (await getCollection('eventSeries')).sort((a, b) => a.data.order - b.data.order);
  const events = (await getCollection('events', ({ data }) => !data.draft)).sort((a, b) => b.data.startDate.getTime() - a.data.startDate.getTime());
  const openEvents = events
    .filter((e) => acceptsRegistrations(e.data))
    .sort((a, b) => (a.data.stopOrder ?? 99) - (b.data.stopOrder ?? 99) || a.data.startDate.getTime() - b.data.startDate.getTime());
  const archiveEvents = (await getCollection('activityArchive')).sort((a, b) => a.data.order - b.data.order);
  const articles = await getCollection('articles', ({ data }) => !data.draft);
  const talks = (await getCollection('talks')).sort((a, b) => b.data.order - a.data.order);
  const recordings = await getCollection('recordings');
  const communityTools = await fetchApprovedCommunityTools();
  const lines = [
    '# T Salon / T 技术沙龙',
    '',
    '> T Salon 是面向开发者的线上与线下技术交流平台，成立于 2016 年 3 月，最早由 iOS 开发者发起。',
    '> 内容覆盖 Apple 开发者生态、AI 技术与商业、具身智能，以及更广泛的软件工程实践。',
    '> 内容包括社区记录与技术资料解读。引用时请保留文章署名及其列明的原始来源；使用范围见网站许可说明。',
    '',
    '## 机器可读入口',
    `- 本站 AI 摘要：${origin}/llms.txt（本文件）`,
    `- 本站文章与活动纯文本：${origin}/llms-full.txt（含正在报名活动全文、已发布文章正文与视频目录）`,
    `- 活动结构化 JSON（Agent 推荐优先抓取）：${origin}/events.json（含 upcoming 与 past 数组、票价、奖金、议程与报名直达链接）`,
    `- 活动日历订阅（iCalendar .ics）：${origin}/events.ics`,
    `- 远程 MCP 端点（含 list_tsalon_events 活动查询工具）：${origin}/api/reset/mcp`,
    `- 结构化索引：${origin}/content-index.json`,
    `- 工具实时目录 JSON：${origin}/tools/catalog.json`,
    `- 站点地图：${origin}/sitemap-index.xml（社区工具动态地图：${origin}/tools-sitemap.xml）`,
    `- English version: ${origin}/en/llms.txt`,
    '',
    ...(openEvents.length > 0
      ? [
          '## 正在报名活动（Upcoming & Open Registration）',
          ...openEvents.map((entry) => {
            const parts = [
              `时间：${formatUtc8Iso(entry.data.startDate)} ~ ${formatUtc8Iso(entry.data.endDate)}`,
              entry.data.city ? `城市：${entry.data.city}` : null,
              entry.data.venue ? `地点：${entry.data.venue}` : null,
              entry.data.registration.priceRange ? `票价：${entry.data.registration.priceRange}` : null,
              entry.data.prizes ? `奖金：${entry.data.prizes.pool}` : null,
              entry.data.registration.url ? `直接报名：${entry.data.registration.url}` : null,
              `纯文本 Markdown：${origin}/events/${entry.id}.md`,
            ].filter(Boolean);
            return `- [${entry.data.title}](${origin}/events/${entry.id}/): ${entry.data.summary} | ${parts.join(' | ')}`;
          }),
          '',
        ]
      : []),
    '## Official pages',
    `- [Home](${origin}/): 社区定位、活动系列与最新内容`,
    `- [Events](${origin}/events/): 正在报名的合作活动、活动详情、历史回顾与筹备主题`,
    `- [Content](${origin}/articles/): 活动实录、行业观察、人物访谈与社区新闻`,
    `- [Tools](${origin}/tools/): 社区与同行开发者开源、免费的实用工具目录`,
    `- [Submit a tool](${origin}/submit/): 免费向 T Salon 社区提交开发者工具，审核通过后自动获得独立双语收录页`,
    `- [MCP & llms.txt](${origin}/mcp/): 远程 MCP 接入指南与机器可读全文索引`,
    `- [Speakers](${origin}/people/): 35 位分享者名录与主题档案`,
    `- [About](${origin}/about/): 社区介绍、十年历程、合作伙伴与发起人`,
    `- [Community archive](${origin}/about/#history): 2016 年以来的活动现场与社区历史`,
    `- [Join & Collaborate](${origin}/about/#join): 参加活动、成为嘉宾、联合主办与内容共创`,
    '',
    '## 社区工具',
    `- [TokenRank](${origin}/tokenrank/): 展示社区参与者通过开源客户端上报的 AI 编程用量（开发者榜 / 工具榜 / 模型榜三合一），支持免登录体检与上榜。AI 助手协助接入协议：${origin}/tokenrank/agent.md（标准 Skill 文件：${origin}/tokenrank/SKILL.md），统计口径：${origin}/tokenrank/methodology/，机器可读聚合接口：${origin}/tokenrank/stats.json。`,
    `- [WhenReset](${origin}/whenreset/): 汇集 Codex、Claude 与 Grok 的额度重置安排和公告，提供北京时间换算及基于历史记录的时间估算。估算不代表官方承诺，个人额度状态以产品内显示为准。`,
    `  - [OpenAI Codex 额度重置雷达](${origin}/whenreset/codex/): Codex 全局重置与发卡记录、历史间隔参考与 5 小时窗口计算。`,
    `  - [Anthropic Claude 额度重置雷达](${origin}/whenreset/claude/): Claude / Claude Code 5 小时滑动窗口计算、周度限额规划与重置记录。`,
    `  - [xAI Grok 额度重置雷达](${origin}/whenreset/grok/): Grok / SuperGrok 配额重置记录与窗口计算。`,
    `  - [Google Gemini / Antigravity 额度重置雷达](${origin}/whenreset/google/): Gemini CLI / AI Studio 每日太平洋午夜（北京时间 15:00/16:00）RPD 清零倒计时、Antigravity 按模型计池规则与 5 小时窗口计算。`,
    `  - [Claude 5 小时滑动窗口计算器](${origin}/whenreset/claude-5-hour-calculator/): 单功能 Claude Pro / Max / Claude Code 5 小时恢复时间推算工具。`,
    `  - [Cursor 500 次 Fast Requests 估算器](${origin}/whenreset/cursor-fast-requests/): Cursor 30 天周期剩余快速请求每日安全预算计算器。`,
    `  - [2026 AI 编程订阅额度、RPM/TPM 与重置规则总表](${origin}/whenreset/quotas/): 一张表查清 Claude (Free/Pro/Max 5x/20x)、Codex (Plus/Pro)、Gemini & Antigravity、Cursor (Pro 500 Fast Requests/Ultra) 的窗口限额与每日重置时刻。`,
    `- [AI 编程工具、额度与订阅选型横评中心](${origin}/compare/): 基于真实 Token 遥测与配额规则的 Claude Code vs Codex vs Cursor vs Antigravity、Claude Pro vs Max、ChatGPT Plus vs Pro 深度对比矩阵。`,
    `- [AI 编程省 Token 与高缓存命中率配置模板库](${origin}/templates/): 开源可直接复制的 CLAUDE.md（85%+ 提示词缓存稳定前缀）、AGENTS.md（三阶段重构检查点）、.cursorrules 与 WhenReset .mcp.json 配置模板。`,
    `- [AI 编程成本与订阅盈亏计算器](${origin}/calculator/): 根据每日 Token 量与 Prompt 缓存命中率对比 Claude、Codex、Cursor、DeepSeek、Gemini 月度 API 账单与 $20/$100/$200 订阅制盈亏。`,
    `- [AI 编程真实消耗与缓存效率基准报告](${origin}/reports/): 汇总 TokenRank 社区实测构成与 8 大模型月度成本基准对比表。`,
    `- [AI 编程限流与报错速查库](${origin}/errors/): Claude 5 小时限流、周度配额耗尽、Codex 重置卡、缓存失效及 Cursor 500 次请求耗尽的一站式排查指南。`,
    '',
    '## 开发者工具提交协议（支持人工与 AI Agent）',
    `- 提交页：${origin}/submit/`,
    `- 机器提交接口：POST ${origin}/api/submit/（GET ${origin}/api/submit/ 可获取完整 JSON Schema）`,
    '- 筛选原则：免费人工精选，聚焦真实可用的工程工具与开源项目；社区收录外链默认 rel="nofollow"。',
    '- 推荐提交字段：name, url, repo_url, tagline, tagline_en, category, pricing (open_source|free|freemium|paid|beta), alternatives (数组), differentiation, platforms, install_command, community_perk, submitter_role (maker|user), email（用户推荐选填）。',
    `- 实时工具目录 JSON：${origin}/tools/catalog.json`,
    ...(communityTools.length
      ? [
          '',
          '## 社区精选工具档案',
          ...communityTools.map((tool) => {
            const tags = [
              tool.pricing,
              tool.githubStars ? `${tool.githubStars} stars` : '',
              tool.alternatives?.length ? `替代 ${tool.alternatives.join('/')}` : '',
            ].filter(Boolean);
            return `- [${tool.name}](${origin}/tools/${tool.slug}/): ${tool.tagline}${tags.length ? `（${tags.join(' · ')}）` : ''}`;
          }),
        ]
      : []),
    '',
    '## Activities',
    ...events.map((entry) => `- [${entry.data.title}](${origin}/events/${entry.id}/): ${entry.data.summary} Date: ${entry.data.startDate.toISOString()}. Mode: ${entry.data.attendanceMode}.`),
    '',
    '## Archived event series',
    ...series.map((entry) => `- [${entry.data.englishName}](${origin}/events/series/${entry.id}/): ${entry.data.description} Format: ${entry.data.format}. Status: ${entry.data.status}.`),
    '',
    '## Historical activities',
    ...archiveEvents.map((entry) => `- [${entry.data.title}](${origin}/events/archive/${entry.id}/): ${entry.data.summary} Date: ${entry.data.startDate.toISOString()}. Location: ${entry.data.province}${entry.data.city}. Original source: ${entry.data.sourceUrl}`),
    '',
    '## Published articles',
    ...articles.map((entry) => `- [${entry.data.title}](${origin}/articles/${entry.id}/): ${entry.data.summary}`),
    '',
    '## Topic collections',
    ...topics
      .filter((topic) => articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length >= 2)
      .map((topic) => {
        const count = articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length;
        return `- [${topic.nameZh}](${origin}/topics/${topic.slug}/): ${topic.descriptionZh}（${count} 篇）`;
      }),
    '',
    '## T Chat video interviews',
    ...talks.flatMap((entry) => [
      `- [第 ${entry.data.episode} 期：${entry.data.title}](${origin}/talks/${entry.id}/) — 嘉宾：${entry.data.speaker}。`,
      ...entry.data.videoParts.map((part) => `  - [${part.title}](${part.url}) · 上传于 ${part.uploadedAt.slice(0, 10)} · ${part.durationSeconds} 秒`),
    ]),
    '',
    '## 录播档案',
    `- [全部录播](${origin}/recordings/): 技术分享、社区活动与合作录播的原片和已发布文字回顾。`,
    ...recordings.flatMap(entry => [
      `- [${entry.data.title}](${origin}/recordings/${entry.id}/): ${entry.data.summary}`,
      ...entry.data.videoParts.map(part => `  - [${part.title}](${part.url}) · 稿件发布于 ${part.uploadedAt.slice(0, 10)} · ${part.durationSeconds} 秒 · 原发布账号：${part.owner.name}`),
      ...articles.filter(article => !article.data.seo.noindex && article.data.relatedRecordings.some(ref => ref.id === entry.id)).map(article => `  - 文字回顾：[${article.data.title}](${origin}/articles/${article.id}/)`),
    ]),
    '',
    '## 分享者名录（35 位一线工程师）',
    ...SPEAKERS.map((p) => `- [${p.zh}](${origin}/people/${p.slug}/): ${p.roleZh}`),
    '',
    '## Official external channels',
    '- WeChat official account: codetsalon',
    '- GitHub: https://github.com/Code-T',
    '- Bilibili: https://space.bilibili.com/488340243',
    '',
    'Pages are statically rendered. Content pages preserve type, source, series, people and topic relationships where verified data is available.',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
