import type { APIRoute } from 'astro';
import { acceptsRegistrations } from '../lib/event-display';
import { getCollection } from 'astro:content';
import topics from '../data/topics.json';
import { topicSlugFor } from '../lib/topics';
import { SPEAKERS } from '../lib/community';
import { COMPARISONS } from '../data/comparisons';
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
    `- 本站文章、活动与选型对比全文：${origin}/llms-full.txt（含正在报名活动全文、13 组选型对比表、已发布文章正文与视频目录）`,
    `- 单页纯文本 Markdown 镜像：任意文章或对比页支持直接追加 .md 获取零噪音原文（如 ${origin}/articles/qwen4-35b-a3b-gguf-vram-engram-guide.md 与 ${origin}/compare/claude-opus-5-6-vs-gpt-6-3-astra.md）`,
    `- 活动结构化 JSON（Agent 推荐优先抓取）：${origin}/events.json（含 upcoming 与 past 数组、票价、奖金、议程与报名直达链接）`,
    `- 活动日历订阅（iCalendar .ics）：${origin}/events.ics`,
    `- 远程 MCP 端点（含 get_reset_forecast、calculate_5h_window、estimate_coding_model_cost、list_tsalon_events）：${origin}/api/reset/mcp`,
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
    `- [Speakers](${origin}/people/): ${SPEAKERS.length} 位分享者名录与主题档案`,
    `- [About](${origin}/about/): 社区介绍、十年历程、合作伙伴与发起人`,
    `- [Community archive](${origin}/about/#history): 2016 年以来的活动现场与社区历史`,
    `- [Join & Collaborate](${origin}/about/#join): 参加活动、成为嘉宾、联合主办与内容共创`,
    '',
    '## 社区工具',
    `- [TokenRank](${origin}/tokenrank/): 展示社区参与者通过开源客户端上报的 AI 编程用量（开发者榜 / 工具榜 / 模型榜三合一），支持免登录体检与上榜。AI 助手协助接入协议：${origin}/tokenrank/agent.md（标准 Skill 文件：${origin}/tokenrank/SKILL.md），统计口径：${origin}/tokenrank/methodology/，机器可读聚合接口：${origin}/tokenrank/stats.json。`,
    `- [WhenReset](${origin}/whenreset/): 汇集 Codex、Claude、Grok、Gemini/Antigravity、GitHub Copilot、Kimi、Windsurf、Cursor 与 DeepSeek 的额度重置安排、倒计时与推送配置。`,
    `  - [OpenAI Codex 额度重置雷达](${origin}/whenreset/codex/): Codex 全局重置与 Tibo (@thsottiaux) 发卡记录、历史间隔参考与 5 小时窗口计算。`,
    `  - [Anthropic Claude 额度重置雷达](${origin}/whenreset/claude/): Claude / Claude Code 5 小时滑动窗口计算、周度限额规划与重置记录。`,
    `  - [xAI Grok 额度重置雷达](${origin}/whenreset/grok/): Grok / SuperGrok 聊天、生图（Imagine）与视频配额重置追踪。`,
    `  - [Google Gemini / Antigravity 额度重置雷达](${origin}/whenreset/google/) & [Antigravity 专页](${origin}/whenreset/antigravity/): 太平洋午夜（北京时间 15:00/16:00）RPD 清零倒计时、第三方模型 429 分池规则。`,
    `  - [GitHub Copilot AI Credits](${origin}/whenreset/copilot/) · [Kimi 每日重置](${origin}/whenreset/kimi/) · [Windsurf Credits](${origin}/whenreset/windsurf/) · [DeepSeek 错峰优惠](${origin}/whenreset/deepseek/) · [Cursor 500 Fast Requests](${origin}/whenreset/cursor-fast-requests/)`,
    `  - [AI 额度重置提醒中心](${origin}/whenreset/alerts/): 免费配置浏览器通知、RSS、飞书/微信 Bark/Telegram/Slack/Discord Webhook 与 MCP 提醒。`,
    `  - [AI 额度重置时区与夏/冬令时换算器](${origin}/whenreset/timezone/): 自动换算 Midnight PT (PDT/PST)、00:00 UTC、00:00 UTC+8 与官方重置公告时刻。`,
    `  - [Claude 周限额配速诊断与 5h 窗口节拍器](${origin}/whenreset/claude-weekly-pacing/): 诊断 "On pace to hit your weekly limit early" 并规划一天多轮 5 小时窗口。`,
    `  - [Claude 5 小时滑动窗口计算器](${origin}/whenreset/claude-5-hour-calculator/) & [2026 配额规则总表](${origin}/whenreset/quotas/)`,
    `- [AI 编程工具、最新模型与记忆框架选型横评中心](${origin}/compare/): 含 ${COMPARISONS.length} 组横向与 1v1 对决（${COMPARISONS.map((c) => `[${c.seoTitleZh.replace(/\s*\|\s*T Salon$/, '')}](${origin}/compare/${c.slug}/)`).join('、')}）。`,
    `- [AI 编程省 Token 与高缓存命中率配置模板库](${origin}/templates/): 开源可直接复制的 CLAUDE.md、AGENTS.md、.cursorrules 与 WhenReset .mcp.json 配置模板。`,
    `- [AI 编程成本与团队预算计算器](${origin}/calculator/): [个人 API vs 订阅盈亏计算器](${origin}/calculator/) & [团队席位费 + Token 消耗联合预算计算器](${origin}/calculator/team-budget/)（支持 5/12/30/100+ 工程师预算导出）。`,
    `- [T Salon AI 编程数据基准与价值指数](${origin}/reports/): [Token 与缓存效率基准报告](${origin}/reports/) & [2026 AI 编程订阅“每美元 API 价值”排行榜](${origin}/reports/ai-subscription-index/)。`,
    `- [T Salon 全球大模型 API 停服倒计时与替代迁移雷达（2027）](${origin}/models/deprecations/): 实时追踪 OpenAI GPT-4o/4.1/TTS-1、Anthropic Claude Opus 4.5、Google Gemini 3.6/3.7 Flash 与阿里云百炼 Qwen3.5/DeepSeek-R1 蒸馏版停服日、代码迁移与月度成本差（JSON 数据集：${origin}/models/deprecations.json；纯文本镜像：${origin}/models/deprecations.md）。`,
    `- [AI 编程限流与原文报错速查库（429 Wiki，21 篇）](${origin}/errors/): 覆盖 Claude 5 小时限流、On pace to hit weekly limit early、Antigravity 429 third-party quota reached、Grok Imagine 生图/视频限流、GitHub Copilot AI credits、Prompt cache expired、Codex Tibo 发卡追踪与重置后仍锁定排查。`,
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
    '## Published articles',
    ...articles
      .sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime())
      .map((entry) => `- [${entry.data.title}](${origin}/articles/${entry.id}/) ([.md](${origin}/articles/${entry.id}.md)): ${entry.data.summary}`),
    '',
    '## Topic collections',
    ...topics
      .filter((topic) => articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length >= 2)
      .map((topic) => {
        const count = articles.filter((entry) => entry.data.topics.some((tag) => topicSlugFor(tag) === topic.slug)).length;
        return `- [${topic.nameZh}](${origin}/topics/${topic.slug}/): ${topic.descriptionZh}（${count} 篇）`;
      }),
    '',
    '## Historical archives, talks & speaker directory',
    `- Full archive of ${series.length} event series, ${archiveEvents.length} historical events, ${talks.length} T Chat video interviews, ${recordings.length} recordings, and ${SPEAKERS.length} speaker profiles: see ${origin}/llms-full.txt, ${origin}/talks/, ${origin}/recordings/, and ${origin}/people/.`,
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
