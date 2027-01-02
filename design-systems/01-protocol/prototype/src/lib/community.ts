import activityArchive from '../data/activity-archive.json' with { type: 'json' };
import teamData from '../data/team.json' with { type: 'json' };

export type Locale = 'zh' | 'en';
export type DomainId = 'ai' | 'apple' | 'web' | 'systems';

export interface DomainInfo {
  id: DomainId;
  zh: string;
  en: string;
}

export const DOMAINS: DomainInfo[] = [
  { id: 'ai', zh: 'AI 与 Agent', en: 'AI & Agents' },
  { id: 'apple', zh: 'Apple 与客户端', en: 'Apple & Mobile' },
  { id: 'web', zh: '前端与图形', en: 'Frontend & Graphics' },
  { id: 'systems', zh: '系统与工程', en: 'Systems & Engineering' },
];

export const domainName = (id: DomainId, locale: Locale) =>
  (DOMAINS.find((d) => d.id === id) ?? DOMAINS[0])[locale];

export function domainForArticle(topics: string[] = [], title = '', slug = ''): DomainId {
  // Prefer shared slugs and topic terms over translated headlines and speaker names.
  const hay = [...topics, slug || title].join(' ').toLowerCase();
  if (/\b(ai|agents?|agentic|llm|gpt|chatgpt|claude|codex|mcp|memos|memmy|prompt|rag|grok|gemini|vibe|whenreset)\b|大模型|记忆|配额|上下文|推理|模型/.test(hay)) return 'ai';
  if (/\b(swift(ui)?|ios|wwdc\d*|apple|xcode|llvm|flutter|android|kotlin|compose|mobile|client|reader|internationalization|1688)\b|客户端|阅读器|排版|音视频|国际化|移动|闲鱼/.test(hay)) return 'apple';
  if (/\b(webpack|webassembly|wasm|web|frontend|lynx|pag|css|react|vue|mpflutter|cross-platform)\b|前端|动效|在线文档|跨端|小程序/.test(hay)) return 'web';
  return 'systems';
}

export type ArticleGenre = 'essay' | 'recap' | 'interview';

export function genreForArticle(type: string, slug = ''): ArticleGenre {
  if (type === 'interview' || slug.startsWith('tchat-')) return 'interview';
  if (type === 'field-note' || slug.endsWith('-recap')) return 'recap';
  return 'essay';
}

export interface Organizer {
  id: string;
  name: string;
  enName: string;
  handle?: string;
  avatar: string;
  order: number;
}

const organizerEnNames: Record<string, string> = {
  mm: 'Yidong Zheng',
  eyrefree: 'EyreFree',
  black: 'Black',
};

export const ORGANIZERS: Organizer[] = [...teamData]
  .sort((a, b) => a.order - b.order)
  .map((item) => ({
    id: item.id,
    name: item.name,
    enName: organizerEnNames[item.id] ?? item.name,
    handle: (item as { handle?: string }).handle,
    avatar: `/images/team/${item.id}-sm.webp`,
    order: item.order,
  }));

type CropSpec = [src: string, width: number, x: number, y: number, size: number];

const chatCrop = (no: number, x = 958, y = 439, size = 320): CropSpec => [
  `talks/tchat-${no}.jpeg`,
  1920,
  x,
  y,
  size,
];
const shanghaiCrop = (id: string, x: number, y: number, size: number): CropSpec => [
  `events/content/7870619038900-${id}.jpeg`,
  1080,
  x,
  y,
  size,
];
const openDayCrop = (x: number, y: number): CropSpec => [
  'events/hdx-3711187585200.jpg',
  720,
  x,
  y - 3,
  68,
];
const archiveAvatarCrop = (eventId: string, index: number): CropSpec => {
  const item = activityArchive.find((entry) => entry.id === eventId);
  const avatars = item?.contentHtml.match(/<img[^>]+class="event-speaker-avatar"[^>]*>/g) ?? [];
  const srcMatch = avatars[index]?.match(/src="\/images\/([^"]+)"/);
  return [srcMatch?.[1] ?? 'share-logo.jpg', 100, 50, 50, 94];
};

export interface SpeakerProfile {
  slug: string;
  zh: string;
  en: string;
  domain: DomainId;
  roleZh: string;
  roleEn: string;
  crop: CropSpec;
  episode: number;
  events: string[];
}

const rawProfiles: Array<[string, string, string, DomainId, string, string, CropSpec, number, ...string[]]> = [
  ['fan-wenjie', '范文杰', 'Fan Wenjie', 'web', 'Webpack / Tecvan', 'Webpack / Tecvan', chatCrop(11, 958, 430, 296), 11, 'shenzhen-frontend-challenges'],
  ['zong-yue', '宗玥', 'Zong Yue', 'ai', 'Memmy 研发负责人', 'Memmy engineering lead', shanghaiCrop('30246051751342623', 548, 377, 654), 0, 'hdx-7870619038900'],
  ['chen-renjian', '陈仁健', 'Chen Renjian', 'web', '腾讯 · PAG 动效', 'Tencent · PAG', chatCrop(17), 17],
  ['dai-ming', '戴铭', 'Dai Ming', 'apple', 'iOS 开发与 LLVM', 'iOS and LLVM', chatCrop(6), 6],
  ['li-zelei', '李泽磊', 'Li Zelei', 'apple', '百度小说 · 排版引擎', 'Baidu · Typesetting', chatCrop(10), 10],
  ['chen-jiaqi', '陈嘉琪', 'Chen Jiaqi', 'ai', 'PPIO · AI 云工程', 'PPIO · AI cloud', shanghaiCrop('30816051751772647', 512, 392, 676), 0, 'hdx-7870619038900'],
  ['yu-hang', '于航', 'Yu Hang', 'web', 'WebAssembly / PayPal', 'WebAssembly / PayPal', chatCrop(14, 958, 404, 244), 14],
  ['qin-mao', '覃貌 Tim', 'Qin Mao Tim', 'ai', 'Zion 开发者生态负责人', 'Zion developer relations', shanghaiCrop('30786051752022665', 512, 395, 687), 0, 'hdx-7870619038900'],
  ['long-yi', '龙熠', 'Long Yi', 'apple', '客户端国际化', 'Mobile i18n & localization', chatCrop(9), 9],
  ['bill', 'Bill', 'Bill', 'web', '字节跳动 · Lynx', 'ByteDance · Lynx', chatCrop(15), 15],
  ['xu-yanfei', '徐雁斐', 'Xu Yanfei', 'ai', '百姓 AI · AI 教育', 'Baixing · AI education', archiveAvatarCrop('hdx-8699104705200', 3), 0, 'hdx-8699104705200'],
  ['cao-licheng', '曹立成', 'Cao Licheng', 'apple', '1688 终端架构', '1688 client architecture', chatCrop(13), 13],
  ['wang-zhenhui', '王振辉（新宿）', 'Wang Zhenhui', 'apple', '闲鱼 · Flutter', 'Xianyu · Flutter', chatCrop(2), 2],
  ['feng-yadong', '丰亚东', 'Feng Yadong', 'systems', '字节跳动 · APM', 'ByteDance · APM', chatCrop(5), 5],
  ['zhang-yanrui', '张彦瑞', 'Zhang Yanrui', 'systems', '知乎 · 埋点治理', 'Zhihu · Instrumentation', chatCrop(12, 727), 12],
  ['wu-yun', '武蕴', 'Wu Yun', 'systems', '知乎 · A/B 实验', 'Zhihu · A/B testing', chatCrop(12, 1199), 12],
  ['lian-shu', '莲叔', 'Lian Shu', 'apple', 'UC · 音视频', 'UC · Media playback', chatCrop(8), 8],
  ['lao-cai', '老财', 'Lao Cai', 'ai', '优设 · AI 助手', 'UISDC · AI assistants', archiveAvatarCrop('hdx-6704677921900', 1), 0, 'hdx-6704677921900'],
  ['yin-bohao', '尹伯昊', 'Yin Bohao', 'ai', '私有大模型实践', 'Private language models', archiveAvatarCrop('hdx-8699104705200', 4), 0, 'hdx-8699104705200', 'yin-bohao-private-model'],
  ['wang-haihua', '王海华', 'Wang Haihua', 'ai', '货拉拉 · 大数据架构', 'Lalamove · Data infrastructure', archiveAvatarCrop('hdx-6704677921900', 0), 0, 'hdx-6704677921900'],
  ['kuang-zhenrong', '匡振荣', 'Kuang Zhenrong', 'ai', 'ChatGPT 与知识工作', 'ChatGPT for knowledge work', archiveAvatarCrop('hdx-6704677921900', 2), 0, 'hdx-6704677921900'],
  ['yang-fan', '杨帆', 'Yang Fan', 'ai', 'CODE.FUN 创始人', 'Founder of CODE.FUN', archiveAvatarCrop('hdx-6704677921900', 3), 0, 'hdx-6704677921900', 'yang-fan-remote-startup'],
  ['ren-kai', '任凯', 'Ren Kai', 'ai', 'ChatGPT 应用开发', 'ChatGPT app development', archiveAvatarCrop('hdx-8699104705200', 1), 0, 'hdx-8699104705200'],
  ['shao-xiaochun', '邵晓春', 'Shao Xiaochun', 'ai', 'UCloud · GPT 应用', 'UCloud · GPT applications', archiveAvatarCrop('hdx-8699104705200', 2), 0, 'hdx-8699104705200', 'shao-xiaochun-gpt-applications'],
  ['xie-wenqing', '谢文清', 'Xie Wenqing', 'web', '飞书 · 在线文档', 'Lark · Document editing', ['news/tchat-launch-5.jpeg', 1080, 750, 774, 86], 0, 'xie-wenqing-collaborative-documents'],
  ['zhao-hongmin', '赵宏民', 'Zhao Hongmin', 'systems', '互联网媒体观察', 'Technology media', chatCrop(4, 280, 394, 245), 4],
  ['fan-feilong', '范飞龙', 'Fan Feilong', 'systems', 'CSDN · 研发管理', 'CSDN · Engineering', chatCrop(4, 268, 793, 280), 4],
  ['cui-minghui', '崔明辉', 'Cui Minghui', 'web', 'MPFlutter / 小程序', 'MPFlutter / Mini programs', ['news/shenzhen-frontend-recap-03.jpg', 1080, 118, 182, 133], 0, 'shenzhen-frontend-challenges'],
  ['zhang-zeya', '张泽亚', 'Zhang Zeya', 'web', '飞书 · 前端工程化', 'Lark · Frontend tooling', ['news/shenzhen-frontend-recap-04.jpg', 1080, 234, 182, 132], 0, 'shenzhen-frontend-challenges'],
  ['chen-hailiang', '陈海亮', 'Chen Hailiang', 'apple', 'Android 功耗优化', 'Android battery & power', openDayCrop(429, 158), 0, 'hdx-3711187585200'],
  ['hu-jiachun', '胡嘉椿', 'Hu Jiachun', 'systems', '云真机测试平台', 'Cloud device farms', openDayCrop(538, 159), 0, 'hdx-3711187585200'],
  ['zhang-deyi', '张德艺', 'Zhang Deyi', 'apple', 'Android 出海应用', 'Global Android apps', openDayCrop(652, 158), 0, 'hdx-3711187585200'],
  ['cao-yanbin', '曹雁彬', 'Cao Yanbin', 'ai', 'AI 与用户反馈', 'AI-driven user feedback', openDayCrop(425, 301), 0, 'hdx-3711187585200'],
  ['zhang-tao', '张涛', 'Zhang Tao', 'apple', '客户端架构与路由', 'Client architecture', openDayCrop(538, 300), 0, 'hdx-3711187585200'],
  ['wang-kaijing', '王恺靖', 'Wang Kaijing', 'apple', 'iOS 动态化路由', 'Dynamic routing on iOS', openDayCrop(652, 300), 0, 'hdx-3711187585200'],
  ['laolv', '老驴', 'Laolv', 'systems', 'Google · 研发质量', 'Google · Engineering quality', chatCrop(1), 1],
  ['kabi', '卡比', 'Kabi', 'apple', '哔哩哔哩 · 移动架构', 'Bilibili · Mobile architecture', chatCrop(3), 3],
  ['yuu', 'Yuu', 'Yuu', 'apple', 'LinkedIn · 移动开发', 'LinkedIn · Mobile engineering', chatCrop(7), 7],
  ['overtrue', 'overtrue', 'overtrue', 'systems', '开源项目维护', 'Open-source maintainer', chatCrop(16), 16],
];

const CROP_TO_SLUG = new WeakMap<CropSpec, string>();

export const SPEAKERS: SpeakerProfile[] = rawProfiles.map(
  ([slug, zh, en, domain, roleZh, roleEn, crop, episode, ...events]) => {
    CROP_TO_SLUG.set(crop, slug);
    return {
      slug,
      zh,
      en,
      domain,
      roleZh,
      roleEn,
      crop,
      episode,
      events: episode ? [`tchat-${episode}`, ...events] : events,
    };
  },
);

export const speakerBySlug = (slug: string) => SPEAKERS.find((p) => p.slug === slug);

export function speakerByName(label: string): SpeakerProfile | undefined {
  const clean = label.replace(/\s+/g, '').toLowerCase();
  return SPEAKERS.find(
    (p) =>
      clean.includes(p.zh.replace(/\s+/g, '').toLowerCase()) ||
      clean.includes(p.en.replace(/\s+/g, '').toLowerCase()),
  );
}

export function speakerName(p: SpeakerProfile, locale: Locale) {
  return locale === 'en' ? p.en : p.zh;
}

export function speakerRole(p: SpeakerProfile, locale: Locale) {
  return locale === 'en' ? p.roleEn : p.roleZh;
}

function avatarKey([src, width, x, y, size]: CropSpec): string {
  const base = src.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  return `${base}-${width}-${x}-${y}-${size}`;
}

export function portraitStyle(_crop: CropSpec) {
  return 'width:100%;height:100%;left:0;top:0;object-fit:cover';
}

export function portraitSrc(crop: CropSpec) {
  const slug = CROP_TO_SLUG.get(crop);
  return slug ? `/images/avatars/${slug}.webp?v=2` : `/images/avatars/${avatarKey(crop)}.webp?v=2`;
}

// Guest names for search and structured data, including speakers without a profile page.
const additionalGuests: Record<string, [string, string][]> = {
  'hdx-7870619038900': [['Rowan · FastGPT', 'Rowan · FastGPT']],
  'lencx-chatgpt-open-source': [['Lencx', 'Lencx']],
  'hdx-8699104705200': [['Lencx', 'Lencx']],
  'du-zhenqiang-tidb': [['杜振强', 'Du Zhenqiang']],
  'corki-remote-work-experience': [['Corki', 'Corki']],
  'guan-yijun-student-remote-work': [['关艺俊', 'Guan Yijun']],
  'jiang-haoqun-open-source-remote': [['蒋豪群', 'Jiang Haoqun']],
  'qi-wei-remote-collaboration': [['齐伟 Nick', 'Nick Qi']],
  'tom-diverse-remote-team': [['Tom', 'Tom']],
  'shanghai-mobile-practices': [['张涛', 'Zhang Tao'], ['王宇', 'Wang Yu'], ['Jake Lin', 'Jake Lin']],
  'shenzhen-frontend-challenges': [['卢依宁', 'Lu Yining'], ['郭树煜', 'Guo Shuyu']],
};

export function sessionGuests(id: string, articleId = '') {
  const guests: { nameZh: string; nameEn: string; slug?: string }[] =
    SPEAKERS.filter((p) => p.events.includes(id)).map((p) => ({ nameZh: p.zh, nameEn: p.en, slug: p.slug }));
  for (const [nameZh, nameEn] of additionalGuests[id] ?? []) guests.push({ nameZh, nameEn });
  if (!articleId || guests.length < 2) return guests;
  const chapter = guests.filter((p) => {
    const key = p.slug ?? p.nameEn.toLowerCase().replaceAll(' ', '-');
    return articleId.includes(`-${key}-`);
  });
  return chapter.length ? chapter : guests;
}

export const PEER_QUESTIONS: Array<[slug: string, zh: string, en: string]> = [
  ['zong-yue', '换一个 Agent，它还记得上次修复的过程吗？', 'Switch agents—does it still remember how you fixed the last bug?'],
  ['fan-wenjie', '一次构建，怎样从入口追到最后一个插件？', 'How do you trace a build from entry point to final plugin?'],
  ['chen-renjian', '同一段设计动效，怎样在每个平台上还原？', 'How do you ship the exact same animation across every platform?'],
  ['dai-ming', '一行代码，经过 LLVM 之后变成了什么？', 'What happens to a line of code as it passes through LLVM?'],
  ['li-zelei', '字号变了，阅读器怎样找回刚才那一页？', 'How do you keep a reader’s place when the font size changes?'],
  ['chen-jiaqi', '模型请求突增时，推理服务怎样稳住响应时间？', 'How do you keep inference latency steady when traffic spikes?'],
  ['yu-hang', '把计算移进 WebAssembly，开销到底省在哪？', 'When does moving compute to WebAssembly actually pay off?'],
  ['qin-mao', 'AI 生成的应用，怎样接上真实的业务数据？', 'How do you wire an AI-generated app into real production data?'],
  ['long-yi', '当语言、时区和历法都变了，代码里的哪些假设会先失效？', 'Which assumptions break first when language, time zone, and calendar change?'],
  ['bill', '同一套界面，怎样让 Web 开发者写出原生的交互手感？', 'How can web developers give a shared UI a genuinely native feel?'],
  ['xu-yanfei', '把 AI 带进课堂，怎样看出学生真的学会了？', 'When AI enters the classroom, how can you tell what students actually learned?'],
  ['cao-licheng', '活动页早上上线、下午下架，怎样做到不用等客户端发版？', 'How do you launch a campaign at 9 a.m. and pull it by 5 p.m.—without an App Store release?'],
  ['wang-zhenhui', '把 Flutter 加进现有客户端，页面和原生能力怎样接起来？', 'How do you wire Flutter screens into an existing native app?'],
  ['feng-yadong', '线上变卡了，怎样用 APM 数据找到该改的那一段代码？', 'Your app slows down in production—how do you trace APM data back to the offending line?'],
  ['zhang-yanrui', '一个埋点从定义到上线，怎样验证每次上报的口径一致？', 'How do you make sure an analytics event still means the same thing in production?'],
  ['wu-yun', 'A/B 实验的指标涨了，怎样确认差异来自实验本身？', 'A metric moves in an A/B test—how do you prove the experiment caused it?'],
  ['lian-shu', '视频首帧出得慢，怎样区分网络、解码和渲染的耗时？', 'Slow first video frame? How do you split network, decode, and render latency?'],
  ['lao-cai', '把 AI 助手接进日常工作，哪些环节还需要人来复核？', 'Where do humans still need to stay in the loop with AI assistants?'],
  ['yin-bohao', '资料留在内网，怎样验证私有模型真的找到了答案？', 'When data stays on-prem, how do you verify your private model actually got it right?'],
  ['yang-fan', '远程团队没有同一张桌子，怎样让工程决策随时可追溯？', 'How does a remote team keep engineering decisions easy to trace?'],
  ['wang-haihua', '业务数据进入大模型应用前，哪些口径要先统一？', 'Which business metrics have to align before you feed company data to an LLM?'],
];

export const TOOL_CATEGORIES = [
  { id: '0', zh: '额度与成本', en: 'Quota & cost' },
  { id: '1', zh: '模型与排障', en: 'Models & errors' },
  { id: '2', zh: 'Agent 接入', en: 'Agent integration' },
  { id: '3', zh: '社区推荐工具', en: 'Community tools' },
];

export const TOOL_GLYPHS: Record<string, string> = {
  clock: '<circle cx="12" cy="13" r="8"/><path d="M10 2h4m-2 7v4l3 2m3-8 1.5-1.5"/>',
  chart: '<path d="M5 19v-6m7 6V5m7 14V9" stroke-width="3.2"/>',
  calc: '<rect x="5" y="2.5" width="14" height="19" rx="3"/><path d="M9 7h6M9 12h.1m2.9 0h.1m2.9 0h.1M9 16h.1m2.9 0h.1m2.9 0h.1"/>',
  limit: '<path d="M10.2 4.6a2.1 2.1 0 0 1 3.6 0l8 13.4a2 2 0 0 1-1.8 3H4a2 2 0 0 1-1.8-3zM12 9v5m0 3h.1"/>',
  link: '<path d="M10 7l2.6-2.6a5 5 0 0 1 7 7L17 14M7 10l-2.6 2.6a5 5 0 0 0 7 7L14 17M8.5 15.5l7-7"/>',
  report: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',
  compare: '<circle cx="8.5" cy="12" r="6.5"/><circle cx="15.5" cy="12" r="6.5"/>',
  code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
};

export interface BuiltinTool {
  path: string;
  group: number;
  symbol: keyof typeof TOOL_GLYPHS;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  featured?: boolean;
  subLinks?: Array<[path: string, zh: string, en: string]>;
}

export const BUILTIN_TOOLS: BuiltinTool[] = [
  {
    path: '/whenreset/',
    group: 0,
    symbol: 'clock',
    nameZh: 'WhenReset',
    nameEn: 'WhenReset',
    descZh: '实时监控 Codex、Claude、Grok 与 Gemini 额度重置、发卡记录与 5 小时窗口',
    descEn: 'Live reset radar for Codex, Claude, Grok, and Gemini quotas plus five-hour window calculators.',
    featured: true,
    subLinks: [
      ['/whenreset/codex/', 'OpenAI Codex 重置', 'OpenAI Codex resets'],
      ['/whenreset/claude/', 'Anthropic Claude 重置', 'Anthropic Claude resets'],
      ['/whenreset/grok/', 'xAI Grok 重置', 'xAI Grok resets'],
      ['/whenreset/google/', 'Google Gemini 清零', 'Google Gemini resets'],
      ['/whenreset/antigravity/', 'Antigravity 配额池', 'Antigravity quotas'],
      ['/whenreset/copilot/', 'GitHub Copilot Credits', 'GitHub Copilot credits'],
      ['/whenreset/kimi/', 'Kimi 每日重置', 'Kimi daily reset'],
      ['/whenreset/windsurf/', 'Windsurf Credits', 'Windsurf credits'],
      ['/whenreset/deepseek/', 'DeepSeek 错峰优惠', 'DeepSeek off-peak'],
      ['/whenreset/alerts/', '重置提醒推送中心', 'Reset alerts & webhooks'],
      ['/whenreset/timezone/', '时区与夏/冬令时换算', 'Timezone & DST converter'],
      ['/whenreset/claude-weekly-pacing/', 'Claude 周配速诊断', 'Claude weekly pacing'],
      ['/whenreset/claude-5-hour-calculator/', '5 小时窗口计算器', '5-hour window calculator'],
      ['/whenreset/cursor-fast-requests/', 'Cursor 快速请求', 'Cursor fast requests'],
      ['/whenreset/quotas/', '2026 配额总表', '2026 quota cheat sheet'],
    ],
  },
  {
    path: '/tokenrank/',
    group: 1,
    symbol: 'chart',
    nameZh: 'TokenRank',
    nameEn: 'TokenRank',
    descZh: '实时开发者 Token 消耗榜单、GitHub 徽章与编程助手用量对比',
    descEn: 'Live developer token leaderboard, shareable GitHub badges, and coding assistant comparisons.',
    featured: true,
    subLinks: [
      ['/tokenrank/connect/', '连接上报脚本', 'Connect upload script'],
      ['/tokenrank/methodology/', '统计与扣重口径', 'Methodology & net tokens'],
    ],
  },
  {
    path: '/calculator/',
    group: 0,
    symbol: 'calc',
    nameZh: '成本计算器',
    nameEn: 'Cost calculator',
    descZh: '对比按量 API、Prompt Cache 命中率与订阅套餐的真实月度花费',
    descEn: 'Compare metered API bills, prompt cache savings, and monthly subscription plans.',
    featured: true,
    subLinks: [
      ['/calculator/', '个人 API vs 订阅计算器', 'Personal API vs subscription'],
      ['/calculator/team-budget/', '团队席位 + Token 预算器', 'Team seat + token budget'],
    ],
  },
  {
    path: '/errors/',
    group: 1,
    symbol: 'limit',
    nameZh: '429 Wiki',
    nameEn: '429 Wiki',
    descZh: 'AI 编程限流、过载、上下文溢出与缓存失效排障指南',
    descEn: 'Troubleshooting guides for rate limits, overload errors, context limits, and cache misses.',
    featured: true,
  },
  {
    path: '/models/deprecations/',
    group: 0,
    symbol: 'radar',
    nameZh: '大模型停服倒计时',
    nameEn: 'Model Deprecation Radar',
    descZh: '2027 全球 OpenAI / Claude / Gemini / 阿里云百炼官方 API 停服倒计时、替代方案与成本差试算',
    descEn: 'Live 2027 API shutdown countdowns, drop-in replacements, and cost delta estimates for OpenAI, Claude, Gemini, and Alibaba Cloud.',
    featured: true,
    subLinks: [
      ['/models/deprecations/', '2027 全量停服与替代总表', '2027 deprecation matrix'],
      ['/models/migrate/openai-gpt-4o-and-gpt-4-1/', 'GPT-4o / 4.1 停服迁移', 'GPT-4o & 4.1 migration'],
      ['/models/migrate/claude-opus-4-5/', 'Claude Opus 4.5 退场迁移', 'Claude Opus 4.5 migration'],
      ['/models/migrate/qwen3-5-plus-dashscope/', '阿里云百炼 Qwen3.5 下线', 'DashScope Qwen3.5 retirement'],
      ['/models/migrate/gemini-3-6-and-3-7-flash/', 'Gemini 3.6/3.7 Flash 迁移', 'Gemini 3.6/3.7 Flash migration'],
    ],
  },
  {
    path: '/mcp/',
    group: 2,
    symbol: 'link',
    nameZh: 'MCP & llms.txt',
    nameEn: 'MCP & llms.txt',
    descZh: '通过远程 MCP 端点查询配额重置记录，或通过 llms.txt 检索社区全文',
    descEn: 'Connect Claude Code, Cursor, or Codex CLI to live reset data and community full-text indexes.',
    featured: true,
  },
  {
    path: '/reports/',
    group: 0,
    symbol: 'report',
    nameZh: '成本基准报告',
    nameEn: 'Cost benchmarks',
    descZh: '用同一份工作量横向对比八组主流编程模型 API 价格与缓存成本',
    descEn: 'Compare eight coding models side by side on an identical engineering workload.',
    subLinks: [
      ['/reports/', 'Token 与缓存基准报告', 'Token & cache benchmark'],
      ['/reports/ai-subscription-index/', '订阅每美元 API 价值榜', 'AI subscription value index'],
    ],
  },
  {
    path: '/compare/',
    group: 1,
    symbol: 'compare',
    nameZh: '编程工具横评',
    nameEn: 'Coding tool comparisons',
    descZh: '深度对比 Claude Code、Codex、Cursor 等开发环境、套餐与计费差异',
    descEn: 'Side-by-side comparisons of Claude Code, Codex, Cursor, pricing tiers, and quota rules.',
  },
  {
    path: '/templates/',
    group: 2,
    symbol: 'code',
    nameZh: '项目配置模板',
    nameEn: 'Project templates',
    descZh: '开箱即用的 CLAUDE.md、AGENTS.md、.cursorrules 与 MCP 省 Token 规则',
    descEn: 'Ready-to-use CLAUDE.md, AGENTS.md, .cursorrules, and MCP setup templates.',
  },
];

export function toolIconSvg(symbol: string) {
  const path = TOOL_GLYPHS[symbol] ?? TOOL_GLYPHS.code;
  return `<span class="tool-icon" data-symbol="${symbol}" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${path}</svg></span>`;
}

export function cleanLegacyEventHtml(rawHtml: string) {
  return String(rawHtml || '')
    .replace(/<span class="mono">[^<]*<\/span>/gi, '')
    .replace(/<p class="event-section-number[^"]*">[^<]*<\/p>/gi, '')
    .replace(/（(?:嘉宾招募中|志愿者招募中)[^）]*）/g, '')
    .replace(/\((?:嘉宾招募中|志愿者招募中)[^)]*\)/g, '')
    .replace(/(&nbsp;|\u00a0)+/g, ' ')
    .replace(/[↗↘]/g, '')
    .replace(/(<h[1-4]\b[^>]*>[^<]*?)[：:。\.，,！!；;]+(<\/h[1-4]>)/gi, '$1$2')
    .replace(/<p>\s*<\/p>/g, '')
    .trim();
}

export const TALK_NOTE_SLUGS = [
  'laolv-engineering-quality',
  'xinsu-flutter-engineering',
  'kabi-mobile-architecture',
  'career-transition-roundtable',
  'fengyadong-apm-engineering',
  'daiming-llvm-learning',
  'yuu-linkedin-mobile',
  'lianshu-audio-video-career',
  'longyi-internationalization',
  'lizelei-reader-engine',
  'fanwenjie-webpack-career',
  'zhihu-tracking-ab',
  'caolicheng-client-architecture',
  'yuhang-webassembly-career',
  'bill-cross-platform-career',
  'overtrue-open-source',
  'chenrenjian-pag',
];

export const RECORDING_TITLES_EN: Record<string, string> = {
  'lencx-chatgpt-open-source': 'Lencx on building an open-source ChatGPT client',
  'yin-bohao-private-model': 'Yin Bohao on private language models',
  'shao-xiaochun-gpt-applications': 'GPT applications with Shao Xiaochun',
  'wwdc23-developer-review': 'WWDC23 through the eyes of developers',
  'xie-wenqing-collaborative-documents': 'Collaborative editors with Xie Wenqing',
  'du-zhenqiang-tidb': 'TiDB and the cloud with Du Zhenqiang',
  'remote-work-questions': 'Remote work Q&A',
  'qi-wei-remote-collaboration': 'Nick Qi on communicating requirements remotely',
  'tom-diverse-remote-team': 'Tom on working with a diverse remote team',
  'jiang-haoqun-open-source-remote': 'Remote work in open source with Jiang Haoqun',
  'guan-yijun-student-remote-work': 'Remote internships with Guan Yijun',
  'yang-fan-remote-startup': 'Building a remote startup with Yang Fan',
  'corki-remote-work-experience': 'A day in remote work with Corki',
  'tsalon-2022-restart': 'T Salon in 2022, a community returns',
  'wwdc22-playground': 'WWDC22.playground, days 0–5',
  'shenzhen-frontend-challenges': 'Frontend engineering in Shenzhen',
  'shanghai-mobile-practices': 'Mobile engineering in Shanghai',
};

export const RECORDING_SUMMARIES_EN: Record<string, string> = {
  'lencx-chatgpt-open-source': 'Lencx revisits the decisions behind an open-source desktop client for ChatGPT.',
  'yin-bohao-private-model': 'Yin Bohao explains how model tuning and workflow orchestration fit together.',
  'shao-xiaochun-gpt-applications': 'Shao Xiaochun shares the practical lessons of building applications with GPT in 2023.',
  'tsalon-2022-restart': 'A one-minute film about the return of the developer meetups in 2022.',
  'wwdc23-developer-review': 'Two discussions on Swift, SwiftUI, UIKit and the first reactions to Vision Pro.',
  'xie-wenqing-collaborative-documents': 'Xie Wenqing walks through online document editor data models, real-time sync, and OT/CRDT collaborative editing algorithms.',
  'du-zhenqiang-tidb': 'Du Zhenqiang explains TiDB distributed architecture, HTAP, cloud-native resource management, and open-source database engineering.',
  'remote-work-questions': 'An open Q&A on remote engineering careers covering async workflows, hiring, English communication, compensation, and team boundaries.',
  'qi-wei-remote-collaboration': 'Nick Qi shares field practices for breaking down requirements, async communication, pairing, and handoffs across distributed time zones.',
  'tom-diverse-remote-team': 'Tom discusses building trust, setting clear delivery expectations, and collaborating across cultures in diverse remote engineering teams.',
  'jiang-haoqun-open-source-remote': 'Jiang Haoqun shares how open-source work translates into remote collaboration, public contribution, meeting prep, and time management.',
  'guan-yijun-student-remote-work': 'Guan Yijun reflects on remote engineering internships as a student, from shipping scoped tasks to spotting product bottlenecks.',
  'yang-fan-remote-startup': 'Yang Fan shares lessons from building a remote-first startup team across cities, hiring, operating norms, and leadership pitfalls.',
  'corki-remote-work-experience': 'Corki outlines daily remote engineering habits, written communication, interview prep, and balancing autonomy with delivery accountability.',
  'wwdc22-playground': 'Six live sessions from the keynote to code labs, design discussions and student projects.',
  'shenzhen-frontend-challenges': 'Five engineers discuss monitoring, MPFlutter, the frontend toolchain, Flutter Web and Webpack performance.',
  'shanghai-mobile-practices': 'Three talks on Android coroutines, a custom rendering engine and MVI in Jetpack Compose.',
};

export const GALLERY_TITLES_EN = [
  'Frontend engineering in Shenzhen',
  'Frontend engineering in Shenzhen',
  'Mobile engineering in Shanghai',
  'Mobile engineering in Shanghai',
  'A typhoon did not stop the meetup',
  'T Salon at iTutorGroup',
  'Mobile development in August',
  'A meetup at DaDa',
  'Our second event with Ele.me',
  'First gathering of the year',
  'A small group discussion',
  'T Salon with Ele.me',
  'Our first meetup with Ele.me',
  'Our first meetup with Ele.me',
  'Our first December',
  'An early iOS talk',
  'The first summer together',
];
