export interface ComparisonRow {
  dimensionZh: string;
  dimensionEn: string;
  valuesZh: string[];
  valuesEn: string[];
}

export interface ComparisonDeepDiveSection {
  heading: string;
  paragraphs: string[];
}

export interface ComparisonCitation {
  labelZh: string;
  labelEn: string;
  url: string;
  urlEn?: string;
}

export interface ComparisonEntry {
  slug: string;
  badge: string;
  publishedAt?: string;
  updatedAt?: string;
  simulatorType?: 'frontier-dec-2026';
  titleZh: string;
  titleEn: string;
  seoTitleZh: string;
  seoTitleEn: string;
  descZh: string;
  descEn: string;
  directVerdictZh: string;
  directVerdictEn: string;
  columnsZh: string[];
  columnsEn: string[];
  rows: ComparisonRow[];
  deepDiveZh?: ComparisonDeepDiveSection[];
  deepDiveEn?: ComparisonDeepDiveSection[];
  whenToChooseZh: { option: string; reason: string }[];
  whenToChooseEn: { option: string; reason: string }[];
  toolPathZh: string;
  toolPathEn: string;
  toolLabelZh: string;
  toolLabelEn: string;
  faqZh: { q: string; a: string }[];
  faqEn: { q: string; a: string }[];
  citations?: ComparisonCitation[];
}

export const COMPARISONS: ComparisonEntry[] = [
  {
    slug: 'claude-code-vs-codex-vs-cursor-vs-antigravity',
    badge: 'AGENT IDE & CLI COMPARISON · 2026',
    titleZh: 'Claude Code vs OpenAI Codex CLI vs Cursor vs Google Antigravity：2026 四大 AI 编程工具配额与架构对比',
    titleEn: 'Claude Code vs OpenAI Codex CLI vs Cursor vs Google Antigravity (2026 Comparison)',
    seoTitleZh: 'Claude Code vs Codex vs Cursor vs Antigravity 2026/2027 对比 | T Salon',
    seoTitleEn: 'Claude Code vs Codex vs Cursor vs Antigravity (2026/2027) | T Salon',
    descZh: '从配额重置机制（5小时窗口 vs 月度500次 vs 太平洋午夜清零）、Prompt Cache 省钱率、多文件重构能力与订阅性价比四个维度，横向对比 Claude Code、OpenAI Codex、Cursor 与 Google Antigravity。',
    descEn: 'Side-by-side 2026 engineering comparison of Claude Code, OpenAI Codex CLI, Cursor, and Google Antigravity across quota reset rules, prompt caching efficiency, and monthly cost.',
    directVerdictZh: '重度终端多文件重构首选 Claude Code（搭配 $100/$200 Max 订阅与 85%+ 缓存命中率）或 OpenAI Codex CLI（擅长异步云端沙箱 + 本地双模）；日常 IDE 实时补全与可视化 Diff 首选 Cursor Pro（$20/500 次 Fast Requests）；需要按模型独立配额池兜底（Flash 不受高阶模型限流影响）及每日固定北京时间 15:00/16:00 清零则选 Google Antigravity / Gemini CLI。',
    directVerdictEn: 'Choose Claude Code ($100/$200 Max) or OpenAI Codex CLI for autonomous multi-file terminal refactoring; choose Cursor Pro ($20/mo, 500 Fast Requests) for interactive IDE diffs and tab completion; choose Google Antigravity & Gemini CLI when you want per-model quota isolation (Flash fallback) and predictable daily Midnight PT resets.',
    columnsZh: ['对比维度', 'Claude Code', 'OpenAI Codex CLI', 'Cursor Pro / Ultra', 'Google Antigravity / Gemini'],
    columnsEn: ['Dimension', 'Claude Code', 'OpenAI Codex CLI', 'Cursor Pro / Ultra', 'Google Antigravity / Gemini'],
    rows: [
      {
        dimensionZh: '核心交互形态',
        dimensionEn: 'Primary Interface',
        valuesZh: ['终端原生 Agent + IDE 插件', '终端 CLI + 云端异步沙箱容器', '独立 AI 原生 IDE（VS Code 分支）', 'Agentic IDE + 内置浏览器/子代理'],
        valuesEn: ['Terminal-native Agent + IDE extension', 'Terminal CLI + Cloud async sandbox', 'Standalone AI IDE (VS Code fork)', 'Agentic IDE + built-in browser/subagents'],
      },
      {
        dimensionZh: '配额限制与重置机制',
        dimensionEn: 'Quota & Reset Mechanism',
        valuesZh: ['5 小时滑动窗口（首条消息起算）+ 7 天周限额', '滑动窗口 + 周限额 + 官方不定期发重置卡（@thsottiaux）', '30 天账单周期（Pro 含 500 次 Fast Requests）', '按模型独立计池 + 每日太平洋午夜（北京时间 15/16 点）清零 RPD'],
        valuesEn: ['5h rolling window (from 1st msg) + 7d weekly cap', 'Rolling window + weekly cap + bonus Reset Cards (@thsottiaux)', '30-day billing cycle (500 Fast Requests on Pro)', 'Per-model quota pools + daily Midnight PT (15:00/16:00 UTC+8) RPD reset'],
      },
      {
        dimensionZh: 'Prompt Cache 缓存折扣',
        dimensionEn: 'Prompt Cache Read Discount',
        valuesZh: ['缓存读 $0.30/1M（常规输入 $3 的 10%）', '缓存读 $0.25/1M（常规输入 $2.50 的 10%）', '订阅制按请求次数扣减（Max Mode 按 Token 计费）', '缓存读约常规输入的 25%（长上下文优势明显）'],
        valuesEn: ['$0.30/1M cache read (90% off $3.00 input)', '$0.25/1M cache read (90% off $2.50 input)', 'Request-metered on Pro; token-billed in Max Mode', '~75% discount on cached context reads'],
      },
      {
        dimensionZh: '主流订阅档位',
        dimensionEn: 'Subscription Tiers',
        valuesZh: ['$20 Pro / $100 Max (5x) / $200 Max (20x)', '$20 ChatGPT Plus / $200 ChatGPT Pro', '$20 Pro / $40 Business / $200 Ultra', 'AI Studio 免费层 / $19.99 Google AI Pro / Ultra'],
        valuesEn: ['$20 Pro / $100 Max (5x) / $200 Max (20x)', '$20 ChatGPT Plus / $200 ChatGPT Pro', '$20 Pro / $40 Business / $200 Ultra', 'Free AI Studio tier / $19.99 Google AI Pro / Ultra'],
      },
      {
        dimensionZh: '限流后的兜底手段',
        dimensionEn: 'Fallback When Rate-Limited',
        valuesZh: ['用 /compact 压缩上下文或切 API Key 按量计费', '核销囤积的 Reset Card 或切换本地/云端模式', '降级至慢速队列（Slow Requests）或开启按量付费', '无缝切换至独立配额池的 Flash / Flash-Lite 模型'],
        valuesEn: ['Run /compact or fall back to pay-as-you-go API key', 'Apply a banked Reset Card or switch local/cloud mode', 'Fall back to Slow Requests queue or usage-based billing', 'Switch to Flash or Flash-Lite (separate model quota bucket)'],
      },
    ],
    whenToChooseZh: [
      { option: '选 Claude Code', reason: '需要跨 10+ 文件做深度架构重构、跑终端测试循环，且愿意通过 /compact 和 CLAUDE.md 管理上下文。' },
      { option: '选 OpenAI Codex CLI', reason: '希望把独立 PR 任务丢给云端沙箱异步执行，同时享受官方高频率的全局重置与发卡福利。' },
      { option: '选 Cursor', reason: '更习惯可视化 GUI Diff 逐行审查代码，且日常以中小粒度功能开发与 Tab 补全为主。' },
      { option: '选 Google Antigravity / Gemini', reason: '需要百万级超长上下文检索、内置浏览器自动化验证，以及高阶模型限流后仍能用 Flash 继续干活。' },
    ],
    whenToChooseEn: [
      { option: 'Choose Claude Code', reason: 'You run deep multi-file refactors and terminal test loops, and manage context with /compact and CLAUDE.md.' },
      { option: 'Choose OpenAI Codex CLI', reason: 'You want to offload parallel PR tasks to cloud sandboxes and benefit from frequent bonus Reset Cards.' },
      { option: 'Choose Cursor', reason: 'You prefer visual inline diffs and fast interactive Tab completions inside a full GUI editor.' },
      { option: 'Choose Google Antigravity / Gemini', reason: 'You need 1M+ context windows, built-in browser verification, and per-model Flash fallback pools.' },
    ],
    toolPathZh: '/whenreset/',
    toolPathEn: '/en/whenreset/',
    toolLabelZh: '在 WhenReset 实时查看四大工具重置状态 →',
    toolLabelEn: 'Check Live Reset Status for All 4 Tools on WhenReset →',
    faqZh: [
      { q: '为什么很多高阶开发者同时混用 Claude Code 和 Codex CLI？', a: '因为两者的 5 小时窗口与周限额完全独立。当 Claude Code 触发 5 小时滑动窗口上限时，基于本地 REFACTOR_PLAN.md 任务单可以直接无缝切到 Codex CLI 或 Antigravity 继续收尾，实现零停工。' },
      { q: '哪款工具的真实社区 Token 吞吐量最高？', a: '根据 T Salon TokenRank 社区遥测数据，Claude Code 与 OpenAI Codex CLI 占据了 80% 以上的重度 Agent 吞吐量，其缓存读取占比普遍在 82%–89% 之间。' },
    ],
    faqEn: [
      { q: 'Why do many engineers pair Claude Code with OpenAI Codex CLI or Antigravity?', a: 'Because their 5-hour windows and weekly caps are independent. Persisting task state in a local markdown checklist lets you hand off work immediately when one provider hits a rolling cap.' },
      { q: 'Which tool generates the highest token volume in real telemetry?', a: 'On the T Salon TokenRank leaderboard, Claude Code and OpenAI Codex CLI account for over 80% of heavy agentic token throughput, typically operating at 82%–89% prompt cache hit rates.' },
    ],
  },
  {
    slug: 'claude-pro-vs-claude-max-vs-api',
    badge: 'SUBSCRIPTION BREAK-EVEN · CLAUDE',
    titleZh: 'Claude Pro ($20) vs Claude Max ($100 / $200) vs API 按量付费：多少 Token 用量值得升级',
    titleEn: 'Claude Pro ($20) vs Claude Max ($100 / $200) vs API Pay-As-You-Go: Break-Even Analysis',
    seoTitleZh: 'Claude Pro vs Max ($100/$200) vs API 哪个划算 | T Salon',
    seoTitleEn: 'Claude Pro vs Claude Max ($100/$200) vs API Cost Comparison | T Salon',
    descZh: '基于 Claude 3.5 Sonnet 与 Opus 官方 API 定价（含 85% Prompt Cache 折扣），定量测算每日消耗多少 Token 时买 $20 Pro、$100 Max (5x) 或 $200 Max (20x) 比直接调 API 更省钱。',
    descEn: 'Quantitative break-even comparison between Claude Pro ($20), Claude Max ($100 5x / $200 20x), and direct Anthropic API billing at 85% vs 0% prompt cache hit rates.',
    directVerdictZh: '以 85% Prompt Cache 命中率、每月工作 22 天计算：只要你每天在 Claude Code 中消耗超过 100 万 Token（月均 2,200 万），$20 Pro 就比按量 API（$20.79/月）划算；每天消耗超过 500 万 Token（月等效 API 账单 $103.95）即可回本 $100 Max (5x)；每天消耗达到 2,500 万 Token（主力全职 Agent 编码，月等效 API 账单 $519.75）时，$200 Max (20x) 能帮你省下 60% 以上的等效 API 费用。',
    directVerdictEn: 'At an 85% prompt cache hit rate over 22 active coding days/month: $20 Pro breaks even against API billing at just ~1M raw tokens/day ($20.79/mo API value); $100 Max (5x) breaks even around ~5M raw tokens/day ($103.95/mo API value); and full-time agentic coders burning 25M tokens/day ($519.75/mo on Sonnet or $1,732.50/mo on Opus) save 60%–88% on $200 Max (20x).',
    columnsZh: ['方案档位', '月费', '5 小时窗口与周配额倍率', 'Sonnet 等效回本线（85% 缓存）', '最适合人群'],
    columnsEn: ['Plan Tier', 'Monthly Fee', '5h Window & Weekly Quota', 'Sonnet Break-Even (85% Cache)', 'Best For'],
    rows: [
      {
        dimensionZh: 'Claude Pro',
        dimensionEn: 'Claude Pro',
        valuesZh: ['$20 / 月', '1x 基准 5 小时窗口 + 基础周限额', '日均 ≥ 100 万 Token（月 22M）', '轻中度辅助编程、每天 1–2 小时 Claude Code'],
        valuesEn: ['$20 / mo', '1x baseline 5h window + standard weekly cap', '>= 1M tokens/day (22M/mo)', 'Light-to-moderate coding, 1–2h Claude Code daily'],
      },
      {
        dimensionZh: 'Claude Max (5x)',
        dimensionEn: 'Claude Max (5x)',
        valuesZh: ['$100 / 月', 'Pro 的 5 倍窗口容量与周额度', '日均 ≥ 500 万 Token（月 110M）', '每天高频使用 Claude Code 的一线全职工程师'],
        valuesEn: ['$100 / mo', '5x Pro window capacity & weekly allowance', '>= 5M tokens/day (110M/mo)', 'Full-time engineers using Claude Code daily'],
      },
      {
        dimensionZh: 'Claude Max (20x)',
        dimensionEn: 'Claude Max (20x)',
        valuesZh: ['$200 / 月', 'Pro 的 20 倍容量 + 高频 Opus 权限', '日均 ≥ 1,000 万 Token（月 220M）', '重度多仓库重构、高频调用 Opus 与多终端并行开发者'],
        valuesEn: ['$200 / mo', '20x Pro capacity + heavy Opus access', '>= 10M tokens/day (220M/mo)', 'Heavy multi-repo refactoring & parallel agent workflows'],
      },
      {
        dimensionZh: 'Anthropic API 按量付费',
        dimensionEn: 'Anthropic API (Pay-As-You-Go)',
        valuesZh: ['按实际 Token 计费', '按 Tier 1–4 速率限制（无 5 小时锁死）', '低频使用（日均 < 100 万 Token）或突发应急', 'CI/CD 自动化脚本、团队共享 Key 或限流时的备用通道'],
        valuesEn: ['Pay per token', 'Tier 1–4 RPM/TPM limits (no 5h lockout)', '< 1M tokens/day or burst overflow', 'CI/CD pipelines, low-volume scripts, or lockout fallback'],
      },
    ],
    whenToChooseZh: [
      { option: '留在 $20 Pro', reason: '你主要在网页端问答或偶尔跑短会话，很少在一个工作日内连续触发两次 5 小时上限。' },
      { option: '升级 $100 / $200 Max', reason: '你把 Claude Code 当主力生产力工具，日均吞吐在 1,000 万–5,000 万 Token 以上，走 API 每月要花 $300–$1,500+。' },
      { option: '配置 API Key 备用', reason: '订阅套餐在关键发布日前夕意外触发周限额时，用按量 API Key 顶过最后几个小时。' },
    ],
    whenToChooseEn: [
      { option: 'Stay on $20 Pro', reason: 'You use Claude for targeted tasks and rarely hit the 5-hour limit more than once a week.' },
      { option: 'Upgrade to $100 / $200 Max', reason: 'Claude Code is your primary daily driver (10M–50M+ tokens/day), where API billing would cost $300–$1,500+/mo.' },
      { option: 'Keep an API Key as backup', reason: 'You want an instant overflow valve when a weekly cap hits right before a production deadline.' },
    ],
    toolPathZh: '/calculator/',
    toolPathEn: '/en/calculator/',
    toolLabelZh: '用 AI 成本计算器测算你的精确盈亏平衡点 →',
    toolLabelEn: 'Calculate Your Exact Break-Even Point in the Cost Calculator →',
    faqZh: [
      { q: '为什么我用 API 跑 Claude Code 一天就花了 $30，而买套餐没感觉这么贵？', a: '因为重度重构每轮都会重发数万 Token 上下文。即便有 85% 缓存，每天 2,500 万 Token 在 Sonnet API 上也要约 $23.6/天（月均 $519.75），所以高吞吐用户用 $100/$200 包月套餐具有极高的成本杠杆。' },
    ],
    faqEn: [
      { q: 'Why did one day of Claude Code on an API key cost me $25+?', a: 'Agentic coding replays tens of thousands of context tokens on every turn. Even at an 85% cache hit rate, 25M tokens/day on Sonnet API costs ~$23.62/day ($519.75 over 22 days), which is why heavy users get massive leverage from flat-rate Max plans.' },
    ],
  },
  {
    slug: 'chatgpt-plus-vs-pro-for-codex',
    badge: 'OPENAI CODEX TIERS · $20 VS $200',
    titleZh: 'ChatGPT Plus ($20) vs ChatGPT Pro ($200) 跑 OpenAI Codex：配额、云端沙箱与重置卡对比',
    titleEn: 'ChatGPT Plus ($20) vs ChatGPT Pro ($200) for OpenAI Codex: Quotas, Sandboxes & Reset Cards',
    seoTitleZh: 'ChatGPT Plus vs Pro 跑 Codex 额度与性价比对比 | T Salon',
    seoTitleEn: 'ChatGPT Plus ($20) vs Pro ($200) for OpenAI Codex | T Salon',
    descZh: '对比 $20 ChatGPT Plus 与 $200 ChatGPT Pro 在运行本地 Codex CLI 与云端异步沙箱时的周配额上限、并发容器数、GPT-5.6 Sol 等效 API 价值及 @thsottiaux 重置卡福利。',
    descEn: 'Compare ChatGPT Plus ($20) and ChatGPT Pro ($200) for OpenAI Codex CLI and cloud sandboxes: weekly usage limits, parallel container caps, API-equivalent value, and Reset Cards.',
    directVerdictZh: '如果每天只跑 3–5 个小 PR 或以本地单线程 Codex CLI 辅助为主，$20 ChatGPT Plus 配合官方不定期的全局重置已足够；如果你每天在本地高频跑 GPT-5.6 Sol（日均 1,500 万 Token 以上，月等效 API 账单达 $415–$693）或需要多任务并行派发云端沙箱，$200 ChatGPT Pro 的高配额池与高并发上限能在半个月内回本。',
    directVerdictEn: 'For 3–5 daily tasks or single-threaded local Codex CLI usage, $20 ChatGPT Plus is sufficient; for heavy full-time engineering (>15M tokens/day on GPT-5.6 Sol, worth $415–$693/mo at API rates) or parallel cloud sandbox workflows, $200 ChatGPT Pro pays for itself within two weeks.',
    columnsZh: ['对比项', 'ChatGPT Plus ($20/月)', 'ChatGPT Pro ($200/月)', 'OpenAI API 按量计费'],
    columnsEn: ['Feature', 'ChatGPT Plus ($20/mo)', 'ChatGPT Pro ($200/mo)', 'OpenAI API (Pay-As-You-Go)'],
    rows: [
      {
        dimensionZh: '本地 Codex CLI 周期配额',
        dimensionEn: 'Local Codex CLI Quota',
        valuesZh: ['基础滑动窗口 + 7 天周限额（重度重构约 2–3 天触顶）', '大幅扩展的 Pro 专属配额池（支持全周高强度连续编码）', '仅受 API Tier RPM/TPM 及账户余额限制'],
        valuesEn: ['Baseline window + 7d weekly cap (heavy refactors hit cap in 2–3 days)', 'Expanded Pro quota pool designed for continuous full-week coding', 'Bound only by API Tier RPM/TPM and credit balance'],
      },
      {
        dimensionZh: '云端异步沙箱并发能力',
        dimensionEn: 'Cloud Sandbox Concurrency',
        valuesZh: ['受限并发队列，长构建易排队', '高优并发沙箱队列，支持多仓库同时派发 PR 任务', '不支持官方托管 Codex 网页沙箱'],
        valuesEn: ['Standard concurrency queue', 'Priority parallel sandbox execution across multiple repos', 'N/A (local CLI / custom container only)'],
      },
      {
        dimensionZh: '重置卡（Reset Card）与全局刷新',
        dimensionEn: 'Reset Cards & Global Flushes',
        valuesZh: ['参与全部用户的全局重置与付费用户发卡活动', '享有最高优先级的定向额度扩容与重置卡发放', '无重置卡（按量实时扣费）'],
        valuesEn: ['Eligible for all-user global resets & paid-tier bonus cards', 'Highest priority for Pro-scoped capacity boosts & bonus cards', 'N/A (metered billing)'],
      },
      {
        dimensionZh: '月等效 API 价值回本点（85% 缓存）',
        dimensionEn: 'Monthly API Break-Even (85% Cache)',
        valuesZh: ['日均 ≥ 75 万 Token（月 16M）', '日均 ≥ 750 万 Token（月 160M）', '日均 < 75 万 Token 时最省钱'],
        valuesEn: ['>= 0.75M tokens/day (16M/mo)', '>= 7.5M tokens/day (160M/mo)', 'Cheapest below 0.75M tokens/day'],
      },
    ],
    whenToChooseZh: [
      { option: '选 ChatGPT Plus ($20)', reason: '刚上手 Codex CLI，或者手里同时还订了 Claude Pro / Cursor Pro 做双工具轮换。' },
      { option: '选 ChatGPT Pro ($200)', reason: '以 OpenAI Codex 为唯一主力编程 Agent，且经常使用云端异步容器并行改代码。' },
    ],
    whenToChooseEn: [
      { option: 'Choose ChatGPT Plus ($20)', reason: 'You use Codex CLI moderately or rotate between Codex and Claude Code / Cursor.' },
      { option: 'Choose ChatGPT Pro ($200)', reason: 'OpenAI Codex is your primary engineering workhorse and you run parallel cloud sandbox tasks daily.' },
    ],
    toolPathZh: '/whenreset/codex/',
    toolPathEn: '/en/whenreset/codex/',
    toolLabelZh: '查看 OpenAI Codex 最新重置与发卡记录 →',
    toolLabelEn: 'View Latest OpenAI Codex Reset & Bonus Card Records →',
    faqZh: [
      { q: '官方发的 Codex 重置卡（Reset Card）会自动生效吗？', a: '不会。全局重置是系统自动清零，而重置卡属于手动核销福利（Banked Rollover），建议在额度即将见底且准备开始大任务前手动使用，并注意不要留到常规自动周重置时被覆盖。' },
    ],
    faqEn: [
      { q: 'Do OpenAI Codex Reset Cards apply automatically?', a: 'No. While global resets clear usage automatically, Reset Cards are manual vouchers (banked rollovers) that eligible users must claim or trigger before an automatic weekly rollover overwrites their cycle.' },
    ],
  },
  {
    slug: 'sonnet-vs-codex-vs-deepseek-vs-gemini-coding-cost',
    badge: 'MODEL PRICING BENCHMARK · 550M/MO',
    titleZh: 'Claude Sonnet vs GPT-5.6 Codex vs DeepSeek V3/R1 vs Gemini 2.5 Pro：AI 编程月度成本与缓存省钱率对决',
    titleEn: 'Claude Sonnet vs GPT-5.6 Codex vs DeepSeek V3/R1 vs Gemini 2.5 Pro: AI Coding Cost Benchmark',
    seoTitleZh: 'Claude vs Codex vs DeepSeek vs Gemini 编程成本对比 | T Salon',
    seoTitleEn: 'Claude Sonnet vs Codex vs DeepSeek vs Gemini Coding Cost | T Salon',
    descZh: '基于月吞吐 5.5 亿 Token（日均 2,500 万 × 22 天，输出占比 2%）的真实 Agent 编码负载，对比 Claude Sonnet、Opus、GPT-5.6 Sol、DeepSeek V3/R1 与 Gemini 2.5 Pro 在 85% 与 0% 缓存命中下的精确月账单。',
    descEn: 'Deterministic monthly cost comparison of Claude 3.5 Sonnet, Opus, GPT-5.6 Codex, DeepSeek V3/R1, and Gemini 2.5 Pro on a 550M tokens/month coding workload at 85% vs 0% prompt cache hit rates.',
    directVerdictZh: '在月吞吐 5.5 亿 Token（日均 2,500 万 × 22 天，85% 缓存命中，2% 输出）的标准主力编程负载下：DeepSeek V3/R1 API 月成本仅需 $65.09（极致性价比，适合预算敏感型纯 API 工作流）；Gemini 2.5 Pro 为 $284.63；Claude 3.5 / Sonnet 为 $519.75；OpenAI Codex / GPT-5.6 Sol 为 $693.00；Claude Opus / Fable 5 高达 $1,732.50。因此使用 Sonnet/Opus/Codex 的重度开发者走 $100/$200 包月订阅最划算，而纯 API 大规模批处理首选 DeepSeek 或 GPT-5.6 Luna ($36.85/月)。',
    directVerdictEn: 'On a standardized 550M tokens/month workload (25M/day × 22 days, 85% cache hit, 2% output): DeepSeek V3/R1 costs just $65.09/mo on pure API; Gemini 2.5 Pro costs $284.63/mo; Claude 3.5 Sonnet costs $519.75/mo; OpenAI Codex (GPT-5.6 Sol) costs $693.00/mo; and Claude Opus costs $1,732.50/mo. Flat-rate $100/$200 subscriptions win decisively for flagship Claude/Codex usage, while DeepSeek and GPT-5.6 Luna ($36.85/mo) dominate pay-as-you-go API batch tasks.',
    columnsZh: ['模型', '单价（输入 / 缓存读 / 输出 每百万）', '85% 缓存命中月账单', '0% 缓存失效月账单', '缓存省钱幅度'],
    columnsEn: ['Model', 'Rates (In / Cache / Out per 1M)', '85% Cache Hit (/mo)', '0% Cache Miss (/mo)', 'Cache Savings'],
    rows: [
      {
        dimensionZh: 'Claude 3.5 / Sonnet',
        dimensionEn: 'Claude 3.5 / Sonnet',
        valuesZh: ['$3.00 / $0.30 / $15.00', '$519.75 / 月', '$1,782.00 / 月', '省 70.8%（差 3.43 倍）'],
        valuesEn: ['$3.00 / $0.30 / $15.00', '$519.75 / mo', '$1,782.00 / mo', '-70.8% (3.43x gap)'],
      },
      {
        dimensionZh: 'OpenAI Codex / GPT-5.6 Sol',
        dimensionEn: 'OpenAI Codex / GPT-5.6 Sol',
        valuesZh: ['$4.00 / $0.40 / $20.00', '$693.00 / 月', '$2,376.00 / 月', '省 70.8%（差 3.43 倍）'],
        valuesEn: ['$4.00 / $0.40 / $20.00', '$693.00 / mo', '$2,376.00 / mo', '-70.8% (3.43x gap)'],
      },
      {
        dimensionZh: 'Claude Opus / Fable 5',
        dimensionEn: 'Claude Opus / Fable 5',
        valuesZh: ['$10.00 / $1.00 / $50.00', '$1,732.50 / 月', '$5,940.00 / 月', '省 70.8%（差 3.43 倍）'],
        valuesEn: ['$10.00 / $1.00 / $50.00', '$1,732.50 / mo', '$5,940.00 / mo', '-70.8% (3.43x gap)'],
      },
      {
        dimensionZh: 'Gemini 2.5 Pro',
        dimensionEn: 'Gemini 2.5 Pro',
        valuesZh: ['$1.25 / $0.30 / $5.00', '$284.63 / 月', '$728.75 / 月', '省 60.9%（差 2.56 倍）'],
        valuesEn: ['$1.25 / $0.30 / $5.00', '$284.63 / mo', '$728.75 / mo', '-60.9% (2.56x gap)'],
      },
      {
        dimensionZh: 'DeepSeek V3 / R1 (API)',
        dimensionEn: 'DeepSeek V3 / R1 (API)',
        valuesZh: ['$0.27 / $0.07 / $1.10', '$65.09 / 月', '$156.20 / 月', '省 58.3%（API 极低地板价）'],
        valuesEn: ['$0.27 / $0.07 / $1.10', '$65.09 / mo', '$156.20 / mo', '-58.3% (Ultra-low API floor)'],
      },
      {
        dimensionZh: 'GPT-5.6 Luna (Mini)',
        dimensionEn: 'GPT-5.6 Luna (Mini)',
        valuesZh: ['$0.20 / $0.02 / $1.20', '$36.85 / 月', '$121.00 / 月', '省 69.5%（高频子任务首选）'],
        valuesEn: ['$0.20 / $0.02 / $1.20', '$36.85 / mo', '$121.00 / mo', '-69.5% (Sub-agent workhorse)'],
      },
    ],
    whenToChooseZh: [
      { option: '主力架构与复杂重构用 Sonnet / Codex', reason: '工具调用稳定性与多文件一次通过率最高，配合 $100/$200 订阅可锁定固定月费上限。' },
      { option: '高频单测生成与日志分析分流给 DeepSeek / Luna / Flash', reason: '按量单价仅为旗舰模型的 1/10 到 1/20，不占用宝贵的旗舰 5 小时配额。' },
    ],
    whenToChooseEn: [
      { option: 'Use Sonnet / Codex for core multi-file architecture', reason: 'Highest tool-use reliability and first-pass patch accuracy, best paired with $100/$200 flat-rate plans.' },
      { option: 'Route sub-tasks & test generation to DeepSeek / Luna / Flash', reason: 'Costs 10x–20x less per token and preserves your flagship 5-hour quota window.' },
    ],
    toolPathZh: '/reports/',
    toolPathEn: '/en/reports/',
    toolLabelZh: '查看完整《2026 AI 编程消耗与缓存效率基准报告》→',
    toolLabelEn: 'Read the Full 2026 AI Coding Token & Cache Benchmark Report →',
    faqZh: [
      { q: '为什么所有模型的 0% 缓存账单都比 85% 缓存贵 2.5 到 3.4 倍？', a: '因为 Agent 编程中 85% 的吞吐量是在重复读取仓库代码和系统提示词。只要前缀不发生动态漂移，这部分 Token 都按 10%–25% 的缓存读取价计费。' },
    ],
    faqEn: [
      { q: 'Why does a 0% cache hit rate multiply every model’s monthly bill by 2.5x–3.4x?', a: 'Because roughly 85% of tokens in agentic coding come from re-reading system rules and repository context on each turn. Healthy prefix caching discounts those reads by 75%–90%.' },
    ],
  },
  {
    slug: 'cursor-500-fast-requests-vs-claude-5-hour-window',
    badge: 'QUOTA MECHANICS · REQUESTS VS WINDOWS',
    titleZh: 'Cursor Pro 500 次 Fast Requests vs Claude 5 小时滑动窗口：哪种计费更抗限流',
    titleEn: 'Cursor Pro 500 Fast Requests vs Claude 5-Hour Rolling Window: Which Quota Lasts Longer',
    seoTitleZh: 'Cursor 500次快速请求 vs Claude 5小时窗口对比 | T Salon',
    seoTitleEn: 'Cursor 500 Fast Requests vs Claude 5-Hour Window | T Salon',
    descZh: '对比 Cursor Pro 的「按月 500 次请求包干」与 Claude Pro/Max 的「5 小时滑动窗口 + 7 天周限额」两种限流模型：哪种工作流容易在月中旬耗尽 Cursor，哪种容易在下午锁死 Claude？',
    descEn: 'Compare Cursor Pro’s 500 monthly Fast Requests against Claude’s 5-hour rolling window and 7-day weekly cap: understand how each quota meters multi-file refactors and how to pace both.',
    directVerdictZh: 'Cursor Pro（月度 500 次 Fast Requests，折合每天约 16–22 次）适合「短平快、每次只改 1–2 个文件」的日常开发，但如果开启 Composer / Max Mode 跑跨仓库大循环，往往 10 天就会烧光整月 500 次配额；Claude 的「5 小时滑动窗口」每 5 小时就能满血复活一次，月总吞吐上限远高于 500 次请求，但要求单次会话不超过 60K–80K Token，否则会在单一下午被锁死 2–3 小时。',
    directVerdictEn: 'Cursor Pro’s 500 monthly Fast Requests (~16–22 requests/day) excel at bursts of targeted 1–2 file edits, but multi-file Composer / Max Mode loops can drain all 500 requests in 10 days. Claude’s 5-hour rolling window refreshes up to several times a day—offering far higher monthly token throughput—provided you compact sessions so you do not lock yourself out mid-afternoon.',
    columnsZh: ['维度', 'Cursor Pro（月度 500 次 Fast Requests）', 'Claude Pro / Max（5 小时窗口 + 7 天周限额）'],
    columnsEn: ['Dimension', 'Cursor Pro (500 Monthly Fast Requests)', 'Claude Pro / Max (5h Window + 7d Weekly Cap)'],
    rows: [
      {
        dimensionZh: '计量单位',
        dimensionEn: 'Metering Unit',
        valuesZh: ['按请求次数（Request Count）扣减；Max Mode 按倍率或 Token 扣减', '按实际输入/输出/缓存权重 Token 总量（Token Weight）动态扣减'],
        valuesEn: ['Per request count (Max Mode consumes multiple requests/tokens)', 'Dynamic token-weighted capacity across input, output, and cache'],
      },
      {
        dimensionZh: '刷新周期',
        dimensionEn: 'Refresh Cycle',
        valuesZh: ['每 30 天（按个人账单日）一次性重置 500 次', '每 5 小时（自窗口首条消息起）滚动刷新 + 每 7 天刷新周限额'],
        valuesEn: ['Resets all 500 requests once every 30-day billing cycle', 'Refreshes 5 hours after your first message + 7-day weekly reset'],
      },
      {
        dimensionZh: '最怕的耗尽陷阱',
        dimensionEn: 'Biggest Depletion Trap',
        valuesZh: ['月初密集用 Composer / Agent 自动跑测试循环，月中提前归零', '单会话不 /clear 累积到 150K+ Token，1 小时内把当前 5 小时窗口吃空'],
        valuesEn: ['Heavy Composer / Max Mode loops early in the month draining all 500 requests', 'Letting a single session snowball past 150K tokens and locking out for 3–4 hours'],
      },
      {
        dimensionZh: '安全配速基准线',
        dimensionEn: 'Safe Daily Pacing Benchmark',
        valuesZh: ['每月 22 个工作日：每天控制在 20–22 次 Fast Requests 以内', '每周 7 天周期：每天控制在周总额度的 14.2% 以内，每 3–5 个文件执行 /compact'],
        valuesEn: ['~20–22 Fast Requests per working day (over 22 days/mo)', '~14.2% of weekly quota per day; run /compact every 3–5 files'],
      },
    ],
    whenToChooseZh: [
      { option: '用 Cursor 500 次估算器控速', reason: '每月过半时输入已用次数，立刻算出剩余每天还能用几次 Fast Requests。' },
      { option: '用 Claude 5 小时窗口计算器排期', reason: '早上 09:00 发首条消息开启窗口，14:00 准时迎来下午场满血重置。' },
    ],
    whenToChooseEn: [
      { option: 'Pace Cursor with the 500 Fast Requests Calculator', reason: 'Check your daily request allowance mid-month before turning on Max Mode.' },
      { option: 'Anchor Claude with the 5-Hour Window Calculator', reason: 'Send your first morning prompt at 09:00 so your afternoon window refreshes right at 14:00.' },
    ],
    toolPathZh: '/whenreset/cursor-fast-requests/',
    toolPathEn: '/en/whenreset/cursor-fast-requests/',
    toolLabelZh: '打开 Cursor 500 次请求估算器与 5 小时计算器 →',
    toolLabelEn: 'Open the Cursor 500 Fast Requests & 5-Hour Calculators →',
    faqZh: [
      { q: 'Cursor 500 次 Fast Requests 用完后会彻底不能用吗？', a: '不会彻底断网，账号会转入无限次的慢速队列（Slow Requests），但在高峰期可能需要排队数秒至数十秒；也可以按需开启 Usage-Based Pricing 按量付费。' },
    ],
    faqEn: [
      { q: 'Does Cursor stop working completely after 500 Fast Requests?', a: 'No. Your account falls back to unlimited Slow Requests (which queue during peak traffic), or you can opt into usage-based billing per request.' },
    ],
  },
  {
    slug: 'antigravity-vs-codex',
    badge: 'PAIRWISE 1V1 · ANTIGRAVITY VS CODEX',
    titleZh: 'Google Antigravity vs OpenAI Codex 深度对比：配额池、重置卡、浏览器代理与真实成本',
    titleEn: 'Google Antigravity vs OpenAI Codex (2026/2027): Quotas, Reset Cards & Agent Workflows',
    seoTitleZh: 'Google Antigravity 和 OpenAI Codex 对比：额度与实测选型 | T Salon',
    seoTitleEn: 'Google Antigravity vs OpenAI Codex: Quotas & Comparison | T Salon',
    descZh: '逐项对比 Google Antigravity 与 OpenAI Codex（ChatGPT Plus/Pro）的核心差异：按模型独立配额池与每日太平洋午夜清零 vs 滑动窗口与官方 Reset Card 重置卡，以及内置浏览器自动化、多模型切换与月度成本。',
    descEn: 'Head-to-head comparison of Google Antigravity and OpenAI Codex CLI/Cloud: per-model quota isolation & Midnight PT daily resets vs rolling windows & @thsottiaux Reset Cards.',
    directVerdictZh: '需要“高阶模型限流后无缝切 Flash 继续干活 + 内置浏览器可视化验收 + 每日固定北京时间 15:00/16:00 清零”选 Google Antigravity；需要“云端异步沙箱并行跑 PR + 高频官方全局重置/重置卡福利 + 深度终端重构”选 OpenAI Codex。重度开发者通常以 Antigravity 做全栈联调，以 Codex 承接离线大重构。',
    directVerdictEn: 'Choose Google Antigravity for per-model quota isolation (Flash fallback when frontier pools exhaust), built-in browser verification, and predictable Midnight PT daily resets. Choose OpenAI Codex for async cloud sandbox PRs, strong terminal refactoring, and frequent official Reset Cards.',
    columnsZh: ['对比维度', 'Google Antigravity', 'OpenAI Codex (CLI / Cloud)'],
    columnsEn: ['Dimension', 'Google Antigravity', 'OpenAI Codex (CLI / Cloud)'],
    rows: [
      {
        dimensionZh: '配额与限流机制',
        dimensionEn: 'Quota & Rate-Limit Model',
        valuesZh: ['按模型独立分池（Gemini / 第三方模型各算各的）+ 5h 滚动窗口 + 每日太平洋午夜清零 RPD', '共享账号 5h 突发窗口 + 7 天滚动周限额 + 不定期官方全局重置与重置卡（@thsottiaux）'],
        valuesEn: ['Per-model isolated quota pools (Gemini vs third-party) + 5h rolling + daily Midnight PT RPD reset', 'Shared 5h burst window + 7-day weekly pool + periodic global resets & Reset Cards (@thsottiaux)'],
      },
      {
        dimensionZh: '典型 429 触顶表现',
        dimensionEn: 'Typical 429 Lockout Behavior',
        valuesZh: ['常见 RESOURCE_EXHAUSTED (429): third-party quota reached，切回 Gemini 原生模型即可续跑', '触发周限额或窗口锁死后需等待窗口滚动、核销 Reset Card 或切 API Key 兜底'],
        valuesEn: ['Often hits third-party quota reached (429); switching to native Gemini/Flash resumes immediately', 'Lockouts pause all Codex tiers until the window rolls over, a Reset Card is redeemed, or API billing takes over'],
      },
      {
        dimensionZh: '执行环境与端到端验证',
        dimensionEn: 'Execution & Verification Environment',
        valuesZh: ['本地 Agentic IDE + 内置可视化浏览器子代理 + Artifacts 截图/报告验收', '终端 CLI + 云端隔离异步沙箱容器（适合并行批量改 PR 与跑单测）'],
        valuesEn: ['Local Agentic IDE + built-in visual browser subagent + artifact screenshots & live verification', 'Terminal CLI + ephemeral cloud async sandboxes (ideal for parallel PR generation & test loops)'],
      },
      {
        dimensionZh: '主流订阅档位',
        dimensionEn: 'Subscription Pricing',
        valuesZh: ['免费预览额度 / $19.99 Google AI Pro / Google AI Ultra', '$20 ChatGPT Plus / $200 ChatGPT Pro / OpenAI API 按量'],
        valuesEn: ['Free preview quota / $19.99 Google AI Pro / Google AI Ultra', '$20 ChatGPT Plus / $200 ChatGPT Pro / OpenAI API'],
      },
      {
        dimensionZh: '公开证据与未知边界',
        dimensionEn: 'Public Evidence vs. Unknowns',
        valuesZh: ['每日 Midnight PT 清零与按模型分池已实测确认；具体第三方模型 5h 动态配额权重随负载调整', '全局重置与发卡历史可在 WhenReset 溯源验证；Plus/Pro 精确周 Token 阈值未对外公示'],
        valuesEn: ['Midnight PT daily resets and per-model buckets are verified; exact third-party 5h weights vary with load', 'Global resets and bonus cards are logged on WhenReset; exact Plus/Pro weekly token thresholds remain undisclosed'],
      },
    ],
    whenToChooseZh: [
      { option: '优先选 Google Antigravity', reason: '你需要前端/全栈真实浏览器点击验证、百万级上下文读整仓，或者不想因为单一模型 429 导致整个下午停工。' },
      { option: '优先选 OpenAI Codex', reason: '你的工作流以纯终端重构、后端单测循环和云端异步派发多个 PR 为主，且已经订阅了 ChatGPT Plus/Pro。' },
    ],
    whenToChooseEn: [
      { option: 'Choose Google Antigravity', reason: 'You need visual browser verification, 1M+ context windows, and instant fallback to Gemini Flash whenever a third-party quota bucket hits 429.' },
      { option: 'Choose OpenAI Codex', reason: 'You run headless terminal refactors, backend test suites, and parallel async cloud PRs on an existing ChatGPT Plus/Pro plan.' },
    ],
    toolPathZh: '/whenreset/antigravity/',
    toolPathEn: '/en/whenreset/antigravity/',
    toolLabelZh: '查看 Antigravity 与 Codex 实时重置规则 →',
    toolLabelEn: 'Check Antigravity & Codex Reset Rules →',
    faqZh: [
      { q: 'Antigravity 和 Codex 哪个更容易触发 429 限流？', a: '如果你在 Antigravity 里重度调用第三方模型，可能会先碰到 third-party quota reached（约 5 小时恢复），但立刻切到 Gemini 原生模型就能继续干活；Codex 在 Plus ($20) 档位跑重度多文件重构通常 2–3 天会触及周上限，需要等周期滚动或官方发重置卡。' },
      { q: 'Antigravity 有类似 Codex 的重置卡（Reset Card）吗？', a: 'Antigravity 不以手动核销的“重置卡”为主，而是采用更可预测的「按模型独立 5 小时窗口 + 每日太平洋午夜 RPD 自动刷新」机制。' },
    ],
    faqEn: [
      { q: 'Which hits rate limits faster: Google Antigravity or OpenAI Codex?', a: 'Heavy third-party model calls in Antigravity can trip a ~5-hour third-party quota reached 429, but native Gemini/Flash pools stay open. On ChatGPT Plus ($20), heavy Codex multi-file refactors often hit the 7-day weekly cap within 2–3 days unless boosted by a Reset Card.' },
      { q: 'Does Google Antigravity issue Reset Cards like OpenAI Codex?', a: 'No. Instead of occasional bonus vouchers, Antigravity relies on predictable per-model rolling windows plus daily Midnight PT resets.' },
    ],
  },
  {
    slug: 'mem0-vs-zep',
    badge: 'AGENT MEMORY 1V1 · MEM0 VS ZEP',
    titleZh: 'Mem0 vs Zep（Graphiti）架构对比：向量提取 vs 时序知识图谱生产环境选型',
    titleEn: 'Mem0 vs Zep (Graphiti) in 2026: Vector Memory vs Temporal Knowledge Graphs',
    seoTitleZh: 'Mem0 vs Zep 对比：Agent 长期记忆架构与成本选型 | T Salon',
    seoTitleEn: 'Mem0 vs Zep: AI Agent Memory Architecture Comparison | T Salon',
    descZh: '从记忆数据结构（混合向量 vs 时序知识图谱 Graphiti）、事实更新与过期淘汰、自托管复杂度、延迟与 API 成本五个维度，实事求是对比 Mem0 与 Zep。',
    descEn: 'Compare Mem0 and Zep (Graphiti) across memory representation, temporal fact invalidation, self-hosting overhead, retrieval latency, and running cost—separating public evidence from unknowns.',
    directVerdictZh: '需要“5 分钟 SDK 快速上线、以用户画像/偏好记忆为主、希望极简云托管或轻量开源接入”选 Mem0；需要“实体关系随时间演变、必须追踪事实生效/失效区间（Temporal Validity）、客服/CRM/合规审计场景强依赖历史状态回溯”选 Zep（Graphiti）。',
    directVerdictEn: 'Choose Mem0 when you want rapid SDK drop-in for user preference and conversational recall with low setup friction. Choose Zep (Graphiti) when your agent must track how facts and entity relationships change over time with explicit temporal validity windows.',
    columnsZh: ['对比维度', 'Mem0', 'Zep (Graphiti)'],
    columnsEn: ['Dimension', 'Mem0', 'Zep (Graphiti)'],
    rows: [
      {
        dimensionZh: '底层记忆模型',
        dimensionEn: 'Core Memory Representation',
        valuesZh: ['LLM 抽取原子记忆 + 向量库（可选图增强）', '双时态知识图谱（Bi-Temporal Knowledge Graph / Graphiti）'],
        valuesEn: ['LLM-extracted atomic memories + vector index (optional graph add-on)', 'Bi-temporal knowledge graph (Graphiti) with valid-from / valid-to edges'],
      },
      {
        dimensionZh: '事实过期与冲突处理',
        dimensionEn: 'Fact Updates & Staleness Handling',
        valuesZh: ['写入时由 LLM 判断 ADD / UPDATE / DELETE，覆盖旧陈述', '保留边的时间区间（t_valid / t_invalid），新事实使旧边失效而非物理抹除'],
        valuesEn: ['LLM decides ADD / UPDATE / DELETE at write time, overwriting prior facts', 'Invalidates superseded edges with timestamps while preserving historical audit trail'],
      },
      {
        dimensionZh: '典型生产适用场景',
        dimensionEn: 'Best Production Workloads',
        valuesZh: ['个人助理、伴侣/教育应用、跨会话用户偏好记忆', '多轮企业客服工单、B2B 销售/CRM 状态追踪、需审计回溯的业务 Agent'],
        valuesEn: ['Personal assistants, coaching/consumer apps, cross-session user preferences', 'Support bots tracking unresolved tickets, B2B CRM agents, auditable enterprise workflows'],
      },
      {
        dimensionZh: '自托管与运维门槛',
        dimensionEn: 'Self-Hosting & Ops Overhead',
        valuesZh: ['开源核心较轻，依赖向量库 + LLM API，单服务即可跑通', 'Graphiti 开源但需维护图数据库（如 Neo4j / FalkorDB）与同步管线'],
        valuesEn: ['Lighter open-source footprint (vector store + LLM API)', 'Graphiti is open-source, but production self-hosting requires operating a graph store (Neo4j/FalkorDB)'],
      },
      {
        dimensionZh: '公开证据 vs 未知边界',
        dimensionEn: 'Public Evidence vs. Unknowns',
        valuesZh: ['官方文档公开了提取流程与云托管阶梯价；高并发写入下的 LLM 抽取隐性 Token 费用需按业务实测', 'Graphiti 论文公开了时序基准评测方法；超大规模图谱更新的 P99 延迟需按自身实体密度压测'],
        valuesEn: ['Extraction pipeline and cloud tiers are documented; hidden write-time LLM token spend depends on message volume', 'Graphiti publishes temporal benchmark methodology; P99 latency under high entity density requires workload-specific load testing'],
      },
    ],
    whenToChooseZh: [
      { option: '选 Mem0', reason: '你的核心诉求是“快速让 Agent 记住用户偏好和历史对话”，不需要复杂的实体关系图谱和历史时间线审计。' },
      { option: '选 Zep (Graphiti)', reason: '你的 Agent 必须准确回答“用户上周说的地址和今天改的新地址哪个生效”，且业务要求完整保留变更历史。' },
    ],
    whenToChooseEn: [
      { option: 'Choose Mem0', reason: 'You want fast integration for conversational recall and user preferences without running a dedicated graph database.' },
      { option: 'Choose Zep (Graphiti)', reason: 'Your agent handles evolving state—like support tickets, orders, or account permissions—where stale facts cause real operational errors.' },
    ],
    toolPathZh: '/en/articles/memos-vs-mem0-zep-letta/',
    toolPathEn: '/en/articles/memos-vs-mem0-zep-letta/',
    toolLabelZh: '延伸阅读：MemOS vs Mem0 vs Zep vs Letta 完整生产对比 →',
    toolLabelEn: 'Read Full Comparison: MemOS vs Mem0 vs Zep vs Letta →',
    faqZh: [
      { q: 'Mem0 和 Zep 哪个总持有成本更低？', a: '不要只看 SaaS 订阅价。两者在写入阶段都会触发后台 LLM 抽取调用：高频短消息对话下，写入 Token 消耗往往超过存储月费；建议按实际对话轮数做 1 周压测并监控每千条消息的提取成本。' },
    ],
    faqEn: [
      { q: 'Which has lower total running cost: Mem0 or Zep?', a: 'Do not judge solely by SaaS tier list prices. Both trigger background LLM calls during memory ingestion; on high-volume chat streams, extraction token bills often outweigh platform fees. Benchmark cost per 1,000 ingested turns on your real traffic.' },
    ],
  },
  {
    slug: 'memos-vs-mem0',
    badge: 'AGENT MEMORY 1V1 · MEMOS VS MEM0',
    titleZh: 'MemOS vs Mem0 工程对比：开源记忆操作系统 vs 轻量记忆 API（自托管、治理与可观测性）',
    titleEn: 'MemOS vs Mem0 (2026): Memory OS vs Managed Memory API for Software Teams',
    seoTitleZh: 'MemOS vs Mem0 对比：企业自托管、记忆治理与选型指南 | T Salon',
    seoTitleEn: 'MemOS vs Mem0: Self-Hosting, Governance & DX Comparison | T Salon',
    descZh: '面向工程与企业团队，对比 MemOS 与 Mem0 在记忆生命周期调度、异步写入校验、可检查 Memory ID、自托管数据主权与企业级权限治理上的核心差异。',
    descEn: 'Compare MemOS and Mem0 for software engineering teams across developer experience, cloud integration, self-hosting ownership, inspectable memory IDs, and enterprise governance.',
    directVerdictZh: '需要“快速调云端 API 跑通 MVP、优先极简开发者接入”选 Mem0；需要“记忆数据完全自持不锁死在第三方 SaaS、支持多类型记忆统一调度（明文/激活/参数级）、可追溯 Memory ID 与异步写入验证”选 MemOS。',
    directVerdictEn: 'Choose Mem0 for fastest time-to-first-prototype with a lightweight managed API. Choose MemOS when your team requires full self-hosted data ownership, structured memory lifecycle governance, async write verification, and inspectable memory IDs without vendor lock-in.',
    columnsZh: ['评估维度', 'MemOS', 'Mem0'],
    columnsEn: ['Dimension', 'MemOS', 'Mem0'],
    rows: [
      {
        dimensionZh: '定位与架构抽象',
        dimensionEn: 'Architecture Positioning',
        valuesZh: ['面向生产 Agent 的记忆操作系统（统一调度明文、工作与长期记忆槽）', '轻量级 Memory Layer API（聚焦对话抽取与向量/图检索）'],
        valuesEn: ['Memory Operating System unifying plaintext, working, and long-term memory cubes', 'Lightweight Memory Layer API focused on conversational extraction and retrieval'],
      },
      {
        dimensionZh: '数据主权与自托管控制',
        dimensionEn: 'Self-Hosting & Data Ownership',
        valuesZh: ['原生面向开源自部署与私有云治理，支持按租户/项目隔离记忆立方（MemCube）', '提供开源库与托管云；高级可视化、图记忆与部分企业功能偏重云端托管版'],
        valuesEn: ['Built for self-hosted and private-cloud ownership with tenant-scoped MemCubes', 'Offers OSS core plus hosted cloud; hosted tier carries flagship dashboard and managed graph features'],
      },
      {
        dimensionZh: '写入可靠性与可检查性',
        dimensionEn: 'Write Verification & Inspectability',
        valuesZh: ['支持异步写入任务 ID 校验与显式 Memory ID 追踪，便于回滚与防记忆投毒', '提供基础记忆 CRUD 与历史记录，复杂生产写入验收需业务侧补齐状态机'],
        valuesEn: ['Supports async write task-ID verification and inspectable memory IDs for rollback and poisoning defense', 'Provides standard memory CRUD and history; production write-verification workflows often need custom wrappers'],
      },
      {
        dimensionZh: '生态集成与上手速度',
        dimensionEn: 'Ecosystem & Time to First Call',
        valuesZh: ['Python SDK / REST / MCP 逐步完善，适合有基础设施能力的工程团队深度定制', '社区教程、LangChain/CrewAI 插件极其丰富，个人开发者 10 分钟可跑通'],
        valuesEn: ['Python SDK, REST, and MCP integrations suited for engineering teams customizing memory pipelines', 'Broad third-party plugin ecosystem (LangChain, CrewAI, etc.); fastest 10-minute quickstart'],
      },
      {
        dimensionZh: '公开证据 vs 未知边界',
        dimensionEn: 'Public Evidence vs. Unknowns',
        valuesZh: ['MemCube 架构与开源代码公开可查；北美大中型企业的长周期 SLA 案例仍处早期积累阶段', '托管 API 文档与社区集成案例公开成熟；私有化企业定制定价与合规审计细则需向官方询价'],
        valuesEn: ['MemCube architecture and OSS codebase are publicly verifiable; long-horizon US enterprise SLA references are still maturing', 'Hosted API docs and integrations are mature; private enterprise licensing and SOC2/HIPAA custom pricing require vendor quotes'],
      },
    ],
    whenToChooseZh: [
      { option: '选 MemOS', reason: '你在做企业级或高可靠 Agent（如编程 Agent、SRE、金融/政企助手），要求记忆可审计、可迁移、可按 ID 回滚且不锁死在单一云厂商。' },
      { option: '选 Mem0', reason: '你在快速验证消费级或中小团队 AI 产品，希望最少运维代码即可接入现成云端记忆 API。' },
    ],
    whenToChooseEn: [
      { option: 'Choose MemOS', reason: 'You are building production coding, SRE, or enterprise agents where memory ownership, inspectable IDs, and private deployment are non-negotiable.' },
      { option: 'Choose Mem0', reason: 'You want the lowest integration effort and fastest community plugin compatibility for a lightweight conversational product.' },
    ],
    toolPathZh: '/en/articles/how-to-choose-a-production-ai-memory-system-in-2026/',
    toolPathEn: '/en/articles/how-to-choose-a-production-ai-memory-system-in-2026/',
    toolLabelZh: '查看《2026 生产级 AI 记忆系统选型框架》→',
    toolLabelEn: 'Read: How to Choose a Production AI Memory System in 2026 →',
    faqZh: [
      { q: '为什么越来越多 US 软件团队评估 MemOS 与 Mem0 时强调“记忆所有权”？', a: '因为一旦把用户偏好和业务上下文锁死在闭源云厂商内部，切换模型或迁移架构时几乎无法无损导出。能提供可检查 Memory ID 与标准导出格式的开源方案能显著降低长期迁移风险。' },
    ],
    faqEn: [
      { q: 'Why do engineering teams emphasize memory ownership when comparing MemOS and Mem0?', a: 'When conversation state and operational knowledge live inside a closed SaaS store, switching models or agent harnesses risks losing accumulated context. Inspectable memory IDs and open export schemas eliminate vendor lock-in.' },
    ],
  },
  {
    slug: 'mem0-vs-zep-vs-letta-personal-ai',
    badge: 'PERSONAL AI MEMORY · 3-WAY GUIDE',
    titleZh: '个人 AI 长期记忆怎么选：Mem0 vs Zep vs Letta（MemGPT）实操选型指南',
    titleEn: 'Mem0 vs Zep vs Letta for Personal AI Memory (2026 Practical Guide)',
    seoTitleZh: 'Mem0 vs Zep vs Letta 个人 AI 记忆对比与推荐 | T Salon',
    seoTitleEn: 'Mem0 vs Zep vs Letta for Personal AI Memory | T Salon',
    descZh: '专门针对个人 AI 助手、本地知识伴侣与独立开发者场景，横向对比 Mem0、Zep 与 Letta（MemGPT）在部署门槛、长期记忆准确度、编辑可控性与月成本上的真实差异。',
    descEn: 'Practical comparison of Mem0, Zep (Graphiti), and Letta (MemGPT) specifically for personal AI memory—covering local setup, self-editing memory blocks, accuracy, and monthly cost.',
    directVerdictZh: '个人开发者想花 10 分钟给现有聊天机器人挂上记忆选 Mem0；想让个人助理拥有“自己可查看、可编辑的常驻人设与记忆块（Core Memory）”并长期运行有状态 Agent 选 Letta；需要跨月追踪个人项目、人际关系与日程事实变更不串台选 Zep (Graphiti)。',
    directVerdictEn: 'Pick Mem0 to add drop-in memory to an existing personal bot in 10 minutes. Pick Letta if you want a stateful agent with transparent, self-editing core memory blocks you can inspect and tweak. Pick Zep (Graphiti) if your personal AI tracks evolving projects, relationships, and timelines where outdated facts must expire.',
    columnsZh: ['对比项', 'Mem0', 'Zep (Graphiti)', 'Letta (原 MemGPT)'],
    columnsEn: ['Dimension', 'Mem0', 'Zep (Graphiti)', 'Letta (ex-MemGPT)'],
    rows: [
      {
        dimensionZh: '个人使用核心优势',
        dimensionEn: 'Personal AI Sweet Spot',
        valuesZh: ['接入最省事，几乎支持所有主流框架与 MCP', '时间线与关系最准，不会把旧计划当新事实', 'Agent 主动管理上下文分页，Core Memory 透明可改'],
        valuesEn: ['Fastest drop-in SDK & MCP setup across almost every framework', 'Best timeline accuracy—old facts expire cleanly instead of colliding', 'Agent actively edits its own pinned Core Memory blocks (transparent & inspectable)'],
      },
      {
        dimensionZh: '架构形态',
        dimensionEn: 'Runtime Architecture',
        valuesZh: ['无状态外挂记忆层（按需读写）', '外部时序图谱服务（自动构建实体边）', '有状态 Agent 运行时（内存页 + 归档检索）'],
        valuesEn: ['Stateless external memory layer (read/write API)', 'External temporal knowledge graph service', 'Stateful agent runtime (in-context memory blocks + archival store)'],
      },
      {
        dimensionZh: '本地私有部署难度',
        dimensionEn: 'Local Self-Host Effort',
        valuesZh: ['低（Python + 本地 Qdrant/Chroma）', '中（需跑 Neo4j 或 FalkorDB 图库）', '中（需运行 Letta Server + Postgres/pgvector）'],
        valuesEn: ['Low (Python + local Qdrant/Chroma)', 'Medium (requires Neo4j or FalkorDB graph engine)', 'Medium (requires Letta Server + Postgres/pgvector)'],
      },
      {
        dimensionZh: '个人日常 Token 成本敏感度',
        dimensionEn: 'Personal Token Burn Profile',
        valuesZh: ['每轮写入触发抽取 LLM，可用小模型压低成本', '构图阶段消耗中等，检索阶段返回精简上下文较省 Token', 'Agent 自主调用记忆编辑工具会增加多轮推理开销'],
        valuesEn: ['Write-time extraction LLM calls (cheap if routed to mini/flash models)', 'Moderate graph-build cost; compact retrieved subgraphs save prompt tokens', 'Autonomous memory tool calls add extra reasoning turns per interaction'],
      },
    ],
    whenToChooseZh: [
      { option: '选 Mem0（个人轻量化首选）', reason: '你已经用 Claude / Cursor / 自建 Telegram Bot，只想外挂一个极简“记住我偏好”的记忆层。' },
      { option: '选 Letta（深度个性化伴侣首选）', reason: '你希望把个人助理当长期数字分身养，随时打开控制台人工审校和编辑它的核心记忆块。' },
      { option: '选 Zep（个人知识与日程管家首选）', reason: '你频繁更新待办、健康、读书或项目进展，最讨厌 AI 反复提起半年前早已过期的旧信息。' },
    ],
    whenToChooseEn: [
      { option: 'Choose Mem0 (Simplest Add-On)', reason: 'You already have a personal bot or MCP workflow and want lightweight preference recall in minutes.' },
      { option: 'Choose Letta (Stateful Companion)', reason: 'You want a long-lived agent whose core memory blocks you can read, edit, and version directly.' },
      { option: 'Choose Zep (Evolving Life/Work Log)', reason: 'Your personal notes, plans, and schedules change constantly and stale recall breaks trust.' },
    ],
    toolPathZh: '/en/articles/agent-memory-observability-12-metrics/',
    toolPathEn: '/en/articles/agent-memory-observability-12-metrics/',
    toolLabelZh: '查看 T Salon《Agent 记忆可观测性 12 项核心指标框架》→',
    toolLabelEn: 'Explore the T Salon 12-Metric Agent Memory Observability Framework →',
    faqZh: [
      { q: '个人用本地 Markdown 文件（如 MEMORY.md）够用吗，什么时候需要上 Mem0/Zep/Letta？', a: '当你的笔记少于 50 条核心偏好时，纯本地 Markdown 文件配合 grep/CLAUDE.md 往往最稳最省钱；只有当跨月对话超过数百轮、手工维护过期信息开始变累时，才值得引入 Mem0、Zep 或 Letta。' },
    ],
    faqEn: [
      { q: 'When should I outgrow a plain Markdown MEMORY.md file for Mem0, Zep, or Letta?', a: 'For fewer than ~50 stable preferences, a plain Markdown file beats any database on cost and transparency. Upgrade to Mem0, Zep, or Letta once you cross hundreds of multi-month sessions and manual pruning stops scaling.' },
    ],
  },
  {
    slug: 'claude-code-vs-codex',
    badge: 'TERMINAL AGENT 1V1 · CLAUDE CODE VS CODEX',
    titleZh: 'Claude Code vs OpenAI Codex CLI 深度对决：5 小时窗口、重置卡、缓存省钱率与长链路重构',
    titleEn: 'Claude Code vs OpenAI Codex CLI (2026): 5h Windows, Reset Cards & Refactoring',
    seoTitleZh: 'Claude Code vs OpenAI Codex CLI 全面对比 | T Salon',
    seoTitleEn: 'Claude Code vs OpenAI Codex CLI Comparison (2026) | T Salon',
    descZh: '一线全职终端开发者视角，对比 Claude Code 与 OpenAI Codex CLI 的配额耐久度、Prompt Cache 实测命中率、Reset Card 发卡补偿、$20/$100/$200 订阅性价比与双工具接力策略。',
    descEn: 'Frontline terminal developer comparison of Claude Code and OpenAI Codex CLI across 5-hour rolling caps, Reset Cards, real TokenRank cache hit rates, and $20/$100/$200 plans.',
    directVerdictZh: '追求“复杂多文件架构推理一次通过率 + 本地交互式 /compact 精准控上下文 + $100 Max (5x) 中档平滑过渡”选 Claude Code；追求“云端异步沙箱并行开多个 PR + $20/$200 档位享受频繁官方全局重置与 Reset Card 发卡福利”选 OpenAI Codex CLI。',
    directVerdictEn: 'Choose Claude Code for deep interactive multi-file refactoring, /compact context control, and a $100 Max (5x) middle tier. Choose OpenAI Codex CLI for parallel cloud sandboxes, crisp diff discipline, and frequent official global resets & bonus Reset Cards.',
    columnsZh: ['核心维度', 'Claude Code', 'OpenAI Codex CLI'],
    columnsEn: ['Dimension', 'Claude Code', 'OpenAI Codex CLI'],
    rows: [
      {
        dimensionZh: '订阅阶梯弹性',
        dimensionEn: 'Subscription Tier Ladder',
        valuesZh: ['$20 Pro → $100 Max (5x) → $200 Max (20x)，有中档过渡', '$20 Plus → $200 Pro，缺少 $100 档位（中间需靠 API 补差）'],
        valuesEn: ['$20 Pro → $100 Max (5x) → $200 Max (20x) with a mid-tier bridge', '$20 Plus → $200 Pro (no $100 bridge; overflow requires API billing)'],
      },
      {
        dimensionZh: '限流与补偿特性',
        dimensionEn: 'Rate Limits & Bonus Resets',
        valuesZh: ['5h 滑动窗口 + 7 天周池；偶尔全局重置，日常极依赖 /compact', '5h 窗口 + 7 天周池；官方（@thsottiaux）频繁发 Reset Card 与里程碑全局刷新'],
        valuesEn: ['5h rolling window + 7d weekly cap; relies heavily on /compact discipline', '5h window + 7d weekly cap; frequent official Reset Cards and milestone flushes (@thsottiaux)'],
      },
      {
        dimensionZh: 'Prompt Cache 缓存效率',
        dimensionEn: 'Prompt Cache Efficiency',
        valuesZh: ['缓存读 $0.30/1M（90% 折扣），TokenRank 社区均值 84%–89%', '缓存读 $0.25–$0.40/1M（90% 折扣），长任务前缀稳定性极高'],
        valuesEn: ['90% discount on cached reads ($0.30/1M Sonnet); 84%–89% typical in TokenRank telemetry', '90% discount on cached reads; very stable prefix caching across multi-turn edits'],
      },
      {
        dimensionZh: '云端并行执行能力',
        dimensionEn: 'Async Cloud Parallelism',
        valuesZh: ['主打本地终端 + 子代理并行，强调即时读写本地环境', '原生双模：本地 CLI + 云端隔离容器，支持同时派发多个独立 PR'],
        valuesEn: ['Local-first terminal & subagent orchestration with direct machine access', 'Hybrid native: local CLI plus cloud sandboxes for parallel async PR execution'],
      },
    ],
    whenToChooseZh: [
      { option: '主力用 Claude Code', reason: '你需要 $100 Max 档位的黄金性价比，且大量工作依赖本地真实数据库、浏览器或复杂构建链实时调试。' },
      { option: '主力用 OpenAI Codex', reason: '你习惯把清晰的需求单同时丢给多个异步沙箱并行写代码+跑 CI，并善于吃满官方发卡窗口。' },
    ],
    whenToChooseEn: [
      { option: 'Make Claude Code Your Primary', reason: 'You want the $100 Max (5x) sweet spot and iterate closely against local services, databases, and build chains.' },
      { option: 'Make OpenAI Codex Your Primary', reason: 'You delegate well-scoped specs to parallel cloud sandboxes and want frequent official Reset Card boosts.' },
    ],
    toolPathZh: '/calculator/team-budget/',
    toolPathEn: '/en/calculator/team-budget/',
    toolLabelZh: '用团队席位 + Token 预算计算器测算组合成本 →',
    toolLabelEn: 'Estimate Combined Seat + Token Budget for Your Team →',
    faqZh: [
      { q: '预算只有 $40/月，买 $20 Claude Pro + $20 ChatGPT Plus 双持比单买 $100 Max 好吗？', a: '如果你单日强度没到全职满载，$20 + $20 双持往往体验更好：两套 5 小时窗口和周限额互相隔离，一家触顶立刻无缝切另一家，不会出现单点锁死。' },
    ],
    faqEn: [
      { q: 'On a $40/mo budget, is $20 Claude Pro + $20 ChatGPT Plus better than one bigger plan?', a: 'For most solo engineers, yes. Two $20 plans give you independent 5-hour and weekly pools—when one locks out, you hand off the checklist and keep shipping.' },
    ],
  },
  {
    slug: 'cursor-vs-antigravity',
    badge: 'AGENTIC IDE 1V1 · CURSOR VS ANTIGRAVITY',
    titleZh: 'Cursor vs Google Antigravity 深度对比：500 次 Fast Requests 与按模型分池配额',
    titleEn: 'Cursor vs Google Antigravity (2026): 500 Fast Requests vs Per-Model Quotas',
    seoTitleZh: 'Cursor vs Google Antigravity 对比：AI IDE 选型与配额差异 | T Salon',
    seoTitleEn: 'Cursor vs Google Antigravity: AI IDE & Quota Comparison | T Salon',
    descZh: '对比两大 AI 原生 IDE——Cursor 与 Google Antigravity：Tab 极速补全与 500 次 Fast Requests 月度配额 vs Agent-First 多代理工作流、内置浏览器实测与按模型独立配额池。',
    descEn: 'Compare Cursor and Google Antigravity across Tab autocomplete, 500 monthly Fast Requests vs per-model daily/rolling quotas, built-in browser testing, and multi-file agent loops.',
    directVerdictZh: '以“高频人工写代码 + 极致 Tab 自动补全 + 逐行 GUI Diff 审阅”为核心选 Cursor；以“把完整功能/验收交给 Agent 自主跑通、需要内置真实浏览器截图验证、不想 10 天烧光 500 次请求陷入慢队列”选 Google Antigravity。',
    directVerdictEn: 'Choose Cursor for industry-leading Tab autocomplete and fast interactive inline diffs while you drive. Choose Google Antigravity for autonomous multi-step agent execution with built-in browser verification and per-model quota pools that reset daily.',
    columnsZh: ['对比项', 'Cursor Pro / Ultra', 'Google Antigravity'],
    columnsEn: ['Dimension', 'Cursor Pro / Ultra', 'Google Antigravity'],
    rows: [
      {
        dimensionZh: '核心交互哲学',
        dimensionEn: 'Core UX Philosophy',
        valuesZh: ['Editor-First：极速 Tab 补全 + 内联 Diff + Composer', 'Agent-First：任务委派 + 计划/工件验收 + 内置浏览器控制'],
        valuesEn: ['Editor-First: ultra-fast Tab completion + inline diffs + Composer', 'Agent-First: delegated plans, artifacts, and built-in browser verification'],
      },
      {
        dimensionZh: '配额耗尽机制',
        dimensionEn: 'Quota & Throttle Mechanics',
        valuesZh: ['30 天周期 500 次 Fast Requests；用完进慢速队列或按量加价', '按模型独立配额桶（Pro/Flash/第三方隔离）+ 每日太平洋午夜清零'],
        valuesEn: ['500 Fast Requests per 30-day cycle; falls back to Slow Queue or metered overages', 'Isolated per-model quota buckets + daily Midnight PT refresh'],
      },
      {
        dimensionZh: '端到端前端/网页验证',
        dimensionEn: 'End-to-End Web Verification',
        valuesZh: ['依赖外部终端或自配 Playwright MCP', '原生内置可操控浏览器与视觉截图回传，改完 UI 自动点测'],
        valuesEn: ['Relies on external terminal scripts or custom Playwright MCP setup', 'Built-in browser subagent verifies live UI renders and clicks automatically'],
      },
      {
        dimensionZh: '主流订阅档位',
        dimensionEn: 'Subscription Pricing',
        valuesZh: ['$20 Pro / $40 Business / $200 Ultra', '免费预览额度 / $19.99 Google AI Pro / Google AI Ultra'],
        valuesEn: ['$20 Pro / $40 Business / $200 Ultra', 'Free preview quota / $19.99 Google AI Pro / Google AI Ultra'],
      },
    ],
    whenToChooseZh: [
      { option: '选 Cursor', reason: '你每天亲自写大量代码，最看重丝滑的 Tab 预测和毫秒级局部改写体验。' },
      { option: '选 Google Antigravity', reason: '你希望把大块全栈功能交给 Agent 从代码到浏览器验收一条龙完成，并利用 Flash 独立池兜底。' },
    ],
    whenToChooseEn: [
      { option: 'Choose Cursor', reason: 'You stay hands-on in the editor all day and prioritize instant Tab predictions and surgical inline edits.' },
      { option: 'Choose Google Antigravity', reason: 'You delegate end-to-end tasks that require browser verification, large context reads, and daily quota refreshes.' },
    ],
    toolPathZh: '/whenreset/cursor-fast-requests/',
    toolPathEn: '/en/whenreset/cursor-fast-requests/',
    toolLabelZh: '打开 Cursor 500 次请求估算器 →',
    toolLabelEn: 'Open Cursor 500 Fast Requests Calculator →',
    faqZh: [
      { q: 'Cursor 500 次 Fast Requests 在高强度 Agent 模式下能撑几天？', a: '如果开启多轮自动修复测试或 Max Mode，重度开发者往往 8–12 天就会用完 500 次；日常稳妥节奏是控制在 20 次/工作日以内。' },
    ],
    faqEn: [
      { q: 'How long do Cursor’s 500 Fast Requests last under heavy Agent mode?', a: 'Under heavy multi-file Composer or Max Mode loops, full-time engineers often burn all 500 requests in 8–12 days. Aim for ~20 requests per working day to stay within the base plan.' },
    ],
  },
  {
    slug: 'grok-vs-claude-vs-codex-resets',
    badge: 'RESET CADENCE BENCHMARK · GROK VS CLAUDE VS CODEX',
    titleZh: 'Grok vs Claude vs Codex vs Cursor 额度重置规则横评：周限额、重置卡与恢复速度',
    titleEn: 'Grok vs Claude vs Codex vs Cursor Reset Rules: Weekly Caps, Cards & Recovery Speed',
    seoTitleZh: 'Grok vs Claude vs Codex 额度重置频率与周限额对比 | T Salon',
    seoTitleEn: 'Grok vs Claude vs Codex vs Cursor Quota Reset Rules | T Salon',
    descZh: '回答开发者最高频问题：Grok 和 Cursor 会像 Claude / Codex 一样触发 7 天周限额吗？哪家发的重置卡（Reset Card）最多？一张表对比四大平台真实恢复节奏。',
    descEn: 'Do Cursor or Grok reset weekly like Claude or Codex? Which provider gives the most bonus resets? Compare rolling windows, weekly caps, and recovery speeds across all four platforms.',
    directVerdictZh: 'Claude 和 OpenAI Codex 同时存在「短滚动窗口 + 7 天周限额」，周初爆肝极易周中锁死；xAI Grok 以短滚动窗口（约 2–5 小时）分模式计量（聊天/生图/视频分池），常规不设硬性 7 天锁死；Cursor 则是整月 30 天 500 次 Fast Requests 包干，无 5 小时锁死但月中烧光会掉进慢速队列。论额外官方全局重置与发卡频率，OpenAI Codex 显著高于其余三家。',
    directVerdictEn: 'Claude and OpenAI Codex both enforce a short rolling window plus a 7-day weekly cap. xAI Grok relies on shorter rolling windows (~2–5h) split across chat, reasoning, and Imagine image/video pools rather than a rigid 7-day lockout. Cursor meters 500 Fast Requests over a 30-day billing cycle. For bonus global resets and Reset Cards, OpenAI Codex leads by a wide margin.',
    columnsZh: ['重置特性', 'OpenAI Codex', 'Anthropic Claude', 'xAI Grok / SuperGrok', 'Cursor Pro'],
    columnsEn: ['Reset Property', 'OpenAI Codex', 'Anthropic Claude', 'xAI Grok / SuperGrok', 'Cursor Pro'],
    rows: [
      {
        dimensionZh: '是否有 7 天周限额？',
        dimensionEn: 'Has 7-Day Weekly Cap?',
        valuesZh: ['有（与 5h 窗口并存）', '有（与 5h 窗口并存，最易提前触发）', '无硬性 7 天锁死（以短滚动窗口为主）', '无周限额（按 30 天账单月总量 500 次计）'],
        valuesEn: ['Yes (alongside 5h burst window)', 'Yes (alongside 5h window; common mid-week bottleneck)', 'No rigid 7-day cap (short rolling windows per mode)', 'No weekly cap (30-day monthly 500 Fast Requests pool)'],
      },
      {
        dimensionZh: '常规最短恢复周期',
        dimensionEn: 'Shortest Regular Recovery',
        valuesZh: ['约 5 小时（自窗口起点）', '5 小时整（自首条消息起算）', '约 2–5 小时滚动恢复（图片/视频独立计池）', '无短窗口等待（超出转慢速队列或按量付费）'],
        valuesEn: ['~5 hours rolling', 'Exact 5h from 1st prompt of cycle', '~2–5h rolling (separate pools for Imagine/Video)', 'Instant fallback to Slow Queue or metered overages'],
      },
      {
        dimensionZh: '官方全局重置 / 发卡频率',
        dimensionEn: 'Official Bonus Resets / Cards',
        valuesZh: ['高（@thsottiaux 定期发布里程碑重置与 Reset Card）', '中低（仅重大发版或严重故障后偶发全局重置）', '低（主要在故障恢复或新模型上线时偶发调整）', '极少（固定按个人账单日每月刷新）'],
        valuesEn: ['High (frequent milestone resets & Reset Cards via @thsottiaux)', 'Low–Medium (major releases or incident recoveries)', 'Low (mostly outage recoveries or launch windows)', 'Rare (strictly follows individual 30-day billing date)'],
      },
      {
        dimensionZh: '限流期间应急通道',
        dimensionEn: 'Lockout Overflow Strategy',
        valuesZh: ['核销囤积的 Reset Card 或切换 OpenAI API Key', '执行 /compact 压缩会话、升 $200 Ultra 或切 API Key', '切不同能力池或等待 2–5h 短窗口自动恢复', '自动降级至无限次慢速队列或开启按量计费'],
        valuesEn: ['Redeem a banked Reset Card or fall back to OpenAI API key', 'Run /compact, upgrade to $200 Ultra, or use Anthropic API key', 'Switch capability pools or wait 2–5h for short window rollover', 'Drop into unlimited Slow Queue or enable usage-based billing'],
      },
    ],
    whenToChooseZh: [
      { option: '怕周中突然断粮', reason: '优先搭配 Claude + Grok 或 Google Gemini（每日固定清零），避免所有任务单押同一个 7 天周池。' },
      { option: '想吃官方发卡与全局刷新红利', reason: '订阅 WhenReset 提醒中心，第一时间接收 OpenAI Codex 与 Claude 全局重置及重置卡通知。' },
    ],
    whenToChooseEn: [
      { option: 'Avoid Mid-Week Lockouts', reason: 'Pair a weekly-capped tool (Claude/Codex) with a daily-reset tool (Google Gemini/Antigravity) or Grok rolling pools.' },
      { option: 'Catch Every Bonus Global Reset', reason: 'Use the WhenReset Alerts Hub (RSS, Webhook, or MCP) to get notified immediately when Codex or Claude flushes quotas.' },
    ],
    toolPathZh: '/whenreset/alerts/',
    toolPathEn: '/en/whenreset/alerts/',
    toolLabelZh: '配置 Codex / Claude / Grok 重置实时提醒 →',
    toolLabelEn: 'Set Up Live Codex / Claude / Grok Reset Alerts →',
    faqZh: [
      { q: 'Grok 和 Cursor 会像 Claude 一样有每周重置吗？', a: '不会。Cursor 是按你订阅日每 30 天刷新一次 500 次 Fast Requests；Grok 主要是 2–5 小时滚动窗口且对话、DeepSearch 与生图/视频配额相互独立。' },
    ],
    faqEn: [
      { q: 'Do Cursor or Grok reset weekly like Claude or Codex?', a: 'No. Cursor resets every 30 days on your billing date (500 Fast Requests), while Grok uses shorter rolling windows (2–5 hours) split by capability (chat, reasoning, image/video).' },
    ],
  },
  {
    slug: 'claude-opus-5-6-vs-gpt-6-3-astra',
    badge: 'FRONTIER CODING BENCHMARK · DEC 2026',
    publishedAt: '2026-12-26',
    updatedAt: '2026-12-26',
    simulatorType: 'frontier-dec-2026',
    titleZh: 'Claude Opus 5.6 / Sonnet 5.6 vs GPT-6.3 Astra vs Gemini Helium：2026 年末四大编程模型价格、272k 阶梯与 Ultra 额度实算',
    titleEn: 'Claude Opus 5.6 & Sonnet 5.6 vs GPT-6.3 Astra vs Gemini Helium: Pricing, 272k Cliff & Coding Quotas',
    seoTitleZh: 'Claude Opus 5.6 vs GPT-6.3 Astra：价格与编程额度对比 | T Salon',
    seoTitleEn: 'Claude Opus 5.6 vs GPT-6.3 Astra: Price & Benchmarks | T Salon',
    descZh: '深度对比 2026 年 12 月新发布的 Claude Opus 5.6、Sonnet 5.6、OpenAI GPT-6.3 Astra 与 Google Gemini Helium：拆解 95% 缓存折扣、Astra 272k 整单翻倍计费悬崖、Terminal-Bench 4.1 成绩与 Claude Ultra 去 5 小时限流规则。',
    descEn: 'Engineering comparison of Claude Opus 5.6, Sonnet 5.6, OpenAI GPT-6.3 Astra, and Gemini Helium (Dec 2026): 95% cache discounts, the 272k context cliff, Terminal-Bench 4.1 scores, and Claude Ultra quotas.',
    directVerdictZh: '全职终端多文件重构首选 Claude Opus 5.6（Terminal-Bench 4.1 达 73.0%，1M 上下文全区间一口价 $4/$20、缓存读 $0.20/1M，搭配 $200 Claude Ultra 可对已认证账号免除 5 小时滑动窗口锁死）；日常高频 IDE 与子代理并发性价比冠军是 Claude Sonnet 5.6（$2/$10、缓存读 $0.10/1M，常开自适应推理）与 Google Gemini Helium（$1.50/$7.50、缓存读 $0.075/1M，五档思考可调）；需要原生音视频感知与跨小时 Persistent Mode 云端沙箱选 GPT-6.3 Astra，但必须通过 /compact 把单轮上下文锁在 272k Token 以内，否则整笔请求将触发翻倍阶梯价（输入 $16 / 缓存 $0.80 / 输出 $60）。',
    directVerdictEn: 'For heavy multi-file repository refactoring, choose Claude Opus 5.6 (73.0% on Terminal-Bench 4.1, flat 1M-context pricing at $4/$20 with $0.20/1M cache reads, and 5-hour session cap removed on $200 Claude Ultra). For high-volume daily IDE and subagent loops, Claude Sonnet 5.6 ($2/$10, $0.10/1M cache reads) and Google Gemini Helium ($1.50/$7.50, $0.075/1M cache reads, 5 thinking tiers) cut monthly token bills by 75%–81% versus Astra. Choose GPT-6.3 Astra for Persistent Mode cloud sandboxes, large code migrations (89.6% Vals v1.1), and native audio/video inputs, but keep prompts below 272k tokens to avoid its non-marginal full-request repricing cliff ($16 in / $0.80 cache / $60 out).',
    columnsZh: ['对比维度', 'Claude Opus 5.6', 'Claude Sonnet 5.6', 'OpenAI GPT-6.3 Astra', 'Google Gemini Helium'],
    columnsEn: ['Dimension', 'Claude Opus 5.6', 'Claude Sonnet 5.6', 'OpenAI GPT-6.3 Astra', 'Google Gemini Helium'],
    rows: [
      {
        dimensionZh: '发布时间与上下文窗口',
        dimensionEn: 'Release Date & Context',
        valuesZh: ['2026-12-21 · 1M 上下文（最大 128k 输出）', '2026-12-21 · 1M 上下文（最大 128k 输出）', '2026-12-11 · 1.05M 上下文（Persistent Mode）', '2026-12-18 · 1,048,576 统一窗口（65,536 输出）'],
        valuesEn: ['2026-12-21 · 1M context (128k max output)', '2026-12-21 · 1M context (128k max output)', '2026-12-11 · 1.05M context (Persistent Mode)', '2026-12-18 · 1,048,576 unified context (65,536 max out)'],
      },
      {
        dimensionZh: '标准 API 单价（每百万 Token）',
        dimensionEn: 'Standard API Price (per 1M)',
        valuesZh: ['输入 $4.00 · 缓存读 $0.20 · 输出 $20.00（5m 缓存写 $5.00）', '输入 $2.00 · 缓存读 $0.10 · 输出 $10.00（5m 缓存写 $2.50）', '≤272k：输入 $8.00 · 缓存读 $0.40 · 输出 $40.00（零缓存写附加费）', '输入 $1.50 · 缓存读 $0.075 · 输出 $7.50（Batch/Flex 5 折）'],
        valuesEn: ['$4.00 in · $0.20 cache read · $20.00 out ($5.00 5m write)', '$2.00 in · $0.10 cache read · $10.00 out ($2.50 5m write)', '≤272k: $8.00 in · $0.40 cache read · $40.00 out ($0 write fee)', '$1.50 in · $0.075 cache read · $7.50 out (50% off Batch/Flex)'],
      },
      {
        dimensionZh: '长上下文与思考计费陷阱',
        dimensionEn: 'Long-Context & Thinking Billing Trap',
        valuesZh: ['1M 内无阶梯涨价；自适应思考按输出计费（指定美区驻留 1.1x）', '1M 内无阶梯涨价；默认 medium 常开思考按输出计费', '超过 272k 输入后整单重算为 $16 输入 / $0.80 缓存 / $60 输出', 'minimal 至 xhigh 五档思考计入 $7.50 输出（思考量较上代降 40%+）'],
        valuesEn: ['Flat rate across full 1M; adaptive thinking billed as output (1.1x US-only geo)', 'Flat rate across full 1M; default medium thinking billed as output', 'Above 272k input, entire request reprices to $16 in / $0.80 cache / $60 out', '5 thinking tiers (minimal to xhigh) billed at $7.50/1M output (>40% leaner than Hydrogen)'],
      },
      {
        dimensionZh: '核心编程与终端基准（公开证据）',
        dimensionEn: 'Coding & Terminal Benchmarks',
        valuesZh: ['Terminal-Bench 4.1: 73.0% · FrontierCode 2.0: 57.6% · BenchCAD 2.1: 91.4%', '多步终端循环逼近上代 Opus，高并发吞吐显著更快', 'Terminal-Bench 4.1 (max): 67.3%（约 $4.40/任务）· Vals 代码迁移 v1.1: 89.6%', '面向多子代理并发、全栈仓库扫描与低思考开销优化'],
        valuesEn: ['Terminal-Bench 4.1: 73.0% · FrontierCode 2.0: 57.6% · BenchCAD 2.1: 91.4%', 'Near-Opus 5.5 multi-step coding accuracy at higher tok/s throughput', 'Terminal-Bench 4.1 (max): 67.3% (~$4.40/task) · Vals Code Migration v1.1: 89.6%', 'Engineered for parallel agent swarms, repo scanning, and lean reasoning'],
      },
      {
        dimensionZh: '重度 Agent 月等效账单（25M/天 · 85% 缓存 · 2% 输出 · 22 天）',
        dimensionEn: 'Monthly API Bill (25M/day · 85% Cache · 2% Out · 22d)',
        valuesZh: ['$599.50 / 月（买 $200 Ultra 立省 67%）', '$299.75 / 月（买 $100 Max 立省 67%）', '≤272k：$1,199.00 / 月；跨过 272k 悬崖则升至 $2,178.00 / 月', '$224.81 / 月（对照 DeepSeek V4.1 Flash 错峰仅 $18.73 / 月）'],
        valuesEn: ['$599.50 / mo ($200 Ultra plan saves 67%)', '$299.75 / mo ($100 Max plan saves 67%)', '≤272k: $1,199.00 / mo; jumps to $2,178.00 / mo above 272k cliff', '$224.81 / mo (vs $18.73 / mo on DeepSeek V4.1 Flash off-peak)'],
      },
      {
        dimensionZh: '订阅档位与限流重置规则',
        dimensionEn: 'Subscription Tiers & Quota Rules',
        valuesZh: ['$100 Max (5x + $100 API 赠金) / $200 Ultra（10x 周池 + $200 API 赠金 + 已认证账号取消 5h 限制）', 'claude.ai 免费层默认模型；$20 Pro 受 5h 滑动窗口 + 7d 周限额约束', '$20 Plus / $200 Pro（5h 滑动窗口 + 周限额 + @thsottiaux 官方重置卡）', '$20 Google AI Pro / $100 (5x) & $200 (20x) Ultra（付费层 5h 滑动 + 周上限，免费层按周刷新）'],
        valuesEn: ['$100 Max (5x + $100 API credits) / $200 Ultra (10x weekly + $200 API credits + 5h cap removed on verified accounts)', 'Default on free claude.ai; $20 Pro enforces 5h rolling window + 7d weekly cap', '$20 Plus / $200 Pro (5h rolling window + weekly cap + @thsottiaux Reset Cards)', '$20 Google AI Pro / $100 (5x) & $200 (20x) Ultra (5h rolling + weekly cap on paid; weekly reset on free)'],
      },
      {
        dimensionZh: '已核实公开证据 vs 待验边界',
        dimensionEn: 'Public Evidence vs. Unknowns',
        valuesZh: ['已核实：$4/$0.20/$20 定价与 1M 平价窗口；待验：Ultra 各账号隐式周封顶精确 Token 阈值', '已核实：$2/$0.10/$10 定价与常开思考；待验：不同 effort 档位隐藏思考 Token 倍率', '已核实：272k 整单重计价与 $4.40/任务均值；待验：Persistent Mode 跨天会话前缀缓存保留时长', '已核实：$1.50/$0.075/$7.50 与五档思考；待验：Antigravity 统一池内 Helium 相对扣减权重'],
        valuesEn: ['Verified: $4/$0.20/$20 rates & flat 1M window. Unknown: exact unpublished weekly token ceiling on Ultra', 'Verified: $2/$0.10/$10 rates & always-on thinking. Unknown: exact hidden thinking multiplier per effort tier', 'Verified: 272k full-request cliff & ~$4.40/task avg. Unknown: multi-day Persistent Mode prefix cache TTL', 'Verified: $1.50/$0.075/$7.50 & 5 thinking levels. Unknown: exact relative weight inside Antigravity unified pool'],
      },
    ],
    deepDiveZh: [
      {
        heading: '1. 拆解 GPT-6.3 Astra 的 272k 整单重计价悬崖（以及为什么 /compact 必须设在 230k）',
        paragraphs: [
          '与传统个人所得税的“超额累进”不同，GPT-6.3 Astra 在 272,000 输入 Token 处采用的是“整单重计价触发器（Full-Request Cliff）”。以一次典型的多文件重构请求为例（85% 命中前缀缓存、15% 为新增上下文与工具输出、本轮生成 4,000 输出 Token）：当输入上下文处在 260k 时，单轮费用为 39k × $8 + 221k × $0.40 + 4k × $40 = $0.560；而仅仅再多读一个测试文件跨到 280k 输入（仅增长 7.7%），整笔 280k 请求立即按长上下文档重算：42k × $16 + 238k × $0.80 + 4k × $60 = $1.102（单轮成本暴涨 96.8%）。同在 280k 规模下，1M 全程平价的 Claude Opus 5.6 单轮仅需 $0.296（Astra 是其 3.72 倍）。',
          '工程对策非常明确：在 OpenAI Codex 或自建 Astra Agent 循环中，永远不要等到模型逼近 1.05M 上限才压缩历史，而应在上下文达到 220k–240k Token 时强制写入本地检查点并执行 /compact，留出 30k–50k 安全缓冲带，单这一条规则即可砍掉近一半的 Astra 长程重构账单。',
        ],
      },
      {
        heading: '2. 四大模型齐聚 95% 缓存读折扣：显式缓存写入税（1.25x）与自动前缀缓存的真实盈亏线',
        paragraphs: [
          '2026 年 12 月这一代前沿模型有一个极易被忽略的共同演进：Claude Opus 5.6（$0.20 vs $4.00）、Sonnet 5.6（$0.10 vs $2.00）、GPT-6.3 Astra（$0.40 vs $8.00）与 Gemini Helium（$0.075 vs $1.50）的缓存命中单价全部降至基准输入价的 5%（即 95% 折扣）。两家在计费结构上的真正差异在于“缓存写入税”：OpenAI 采用自动前缀缓存且写入不加价（按 1.0x 基准输入计费）；Anthropic 则对 5 分钟 TTL 缓存写入收取 1.25x（Opus 5.6 为 $5.00/1M，1 小时 TTL 为 2.0x $8.00/1M；若开启 inference_geo 美区数据驻留则全项再乘 1.1x）。',
          '很多团队担心 Anthropic 的 1.25x 写入费会吞掉折扣，用算式算清即可消除误判：假设固定系统提示词与仓库索引共 N 百万 Token，不开启缓存连跑 2 轮成本为 2.00N；开启 Anthropic 5 分钟缓存后第 1 轮写入 1.25N + 第 2 轮命中 0.05N = 1.30N——也就是说只要 5 分钟内复用达到 2 次即净省 35%，而在典型 20 轮连续终端编码会话中（1.25 + 19 × 0.05 = 2.20 vs 无缓存 20.00），写入附加费摊薄后占总账单不到 2%，实际综合折扣依然高达 89%。前提只有一条：严禁在 CLAUDE.md 头部塞动态时间戳或每轮变动 MCP 工具列表，锁死静态前缀。',
        ],
      },
      {
        heading: '3. 生产级混合路由蓝图：如何把 12 人团队月度 Token 成本压低 70% 而不降代码质量',
        paragraphs: [
          '没有任何单一模型值得吃下团队 100% 的请求。结合 T Salon TokenRank 遥测分布，最高效的分层路由架构是：① 顶层架构拆解、跨 15+ 文件复杂重构与 300k–800k 大仓全局推理交由 Claude Opus 5.6（主力席位配 $200 Claude Ultra 免除 5 小时锁死，附赠的 $200 API 额度用于突发峰值）；② 日常 80% 的 IDE 局部实现、单测补齐与并行子代理交由 Claude Sonnet 5.6（$2/$10）或 Gemini Helium（$1.50/$7.50，常规编辑将思考档位锁在 low/medium 避免空耗 $7.50 输出费）；③ 需要数小时无人值守云端沙箱迁移或原生音视频多模态调试时调用 GPT-6.3 Astra（严格配 230k 自动压缩守卫）；④ CI 流水线自动化 PR 初审与夜间批跑切至 DeepSeek V4.1 Flash 错峰时段（$0.15/$0.60，缓存命中仅 $0.003/1M）或内网已有的 Qwen4-35B-A3B 本地节点。',
        ],
      },
    ],
    deepDiveEn: [
      {
        heading: '1. Anatomy of GPT-6.3 Astra’s 272k Full-Request Cliff (and the 230k /compact Rule)',
        paragraphs: [
          'Unlike marginal tax brackets, GPT-6.3 Astra enforces a full-request repricing trigger at 272,000 input tokens. Consider a typical multi-file refactor turn with 85% cached prefix hits, 15% fresh input/tool output, and 4,000 generated output tokens: at 260k input tokens, that single turn costs 39k × $8 + 221k × $0.40 + 4k × $40 = $0.560. Reading one extra test file to reach 280k input tokens (+7.7% context) reprices every token in the request to the long-context tier: 42k × $16 + 238k × $0.80 + 4k × $60 = $1.102 (+96.8% for a single turn). At the exact same 280k context size, flat-rate Claude Opus 5.6 costs just $0.296—making Astra 3.72x more expensive past the cliff.',
          'The operational fix is straightforward: never let Astra sessions drift toward its 1.05M ceiling. Trigger an automated checkpoint and /compact cycle at 220k–240k tokens so tool outputs have a 30k–50k buffer below 272k, cutting long-horizon Astra API spend nearly in half.',
        ],
      },
      {
        heading: '2. Universal 95% Cache-Read Discounts vs. Explicit Cache-Write Taxes (1.25x vs. 0 Surcharge)',
        paragraphs: [
          'All four December 2026 frontier models converged on a 95% (0.05x) cached-read discount off base input rates: Opus 5.6 ($0.20 vs $4.00), Sonnet 5.6 ($0.10 vs $2.00), GPT-6.3 Astra ($0.40 vs $8.00), and Gemini Helium ($0.075 vs $1.50). Where billing diverges is cache creation: OpenAI applies automatic prefix caching with zero write surcharge (1.0x input on first miss), whereas Anthropic bills 1.25x ($5.00/1M on Opus 5.6, $2.50/1M on Sonnet 5.6) for 5-minute TTL cache writes and 2.0x for 1-hour TTL writes (plus an optional 1.1x multiplier across all token types when US-only inference_geo routing is specified).',
          'Does Anthropic’s 1.25x write multiplier hurt coding agents? Run the exact two-turn math on a static prefix of N million tokens: two uncached turns cost 2.00N, while writing once and hitting once within 5 minutes costs 1.25N + 0.05N = 1.30N (already a 35% net saving on turn 2). Over a typical 20-turn terminal coding loop (1.25 + 19 × 0.05 = 2.20 vs 20.00 uncached), the upfront write tax amortizes to under 2% of total cost—yielding an effective 89% discount as long as your CLAUDE.md header and MCP tool definitions stay deterministic.',
        ],
      },
      {
        heading: '3. Production Multi-Model Routing Blueprint for Engineering Teams',
        paragraphs: [
          'Routing 100% of developer traffic to a single flagship wastes budget or hits rate limits prematurely. Based on T Salon TokenRank telemetry, high-output teams split workloads into four tiers: (1) Cross-module architecture refactors and 300k–800k context synthesis on Claude Opus 5.6 (backed by $200 Claude Ultra seats to eliminate 5-hour session lockouts, using the bundled $200 API credits for burst overflow); (2) 80% of daily IDE edits and parallel subagents on Claude Sonnet 5.6 ($2/$10) or Google Gemini Helium ($1.50/$7.50 with thinking pinned to low/medium on routine edits); (3) Unattended multi-hour Persistent Mode migrations or native audio/video debugging on GPT-6.3 Astra (guarded by a 230k compaction cap); and (4) Automated CI/PR linting and batch test generation on DeepSeek V4.1 Flash off-peak ($0.15/$0.60, $0.003/1M cache hits) or local Qwen4-35B-A3B nodes.',
        ],
      },
    ],
    whenToChooseZh: [
      { option: '选 Claude Opus 5.6（配 $100 Max / $200 Ultra）', reason: '需要超过 272k 甚至 500k+ 仓库上下文做跨模块重构且不想被阶梯翻倍计费背刺，同时在 Terminal-Bench 级终端闭环里追求最高一次通过率（73.0%）。' },
      { option: '选 Claude Sonnet 5.6 或 Gemini Helium', reason: '团队日常 80% 的功能开发、子代理并发与 PR 审查——单价仅为 Astra 的 1/4 到 1/5，若再把 CI 批处理切到 DeepSeek V4.1 Flash 错峰（$0.15/$0.60），整体 API 预算可压缩 80% 以上。' },
      { option: '选 OpenAI GPT-6.3 Astra', reason: '重度依赖 Codex 云端异步沙箱、跨小时 Persistent Mode 自动代码迁移（Vals v1.1 达 89.6%）或需要原生音视频输入联调，且能严格通过 /compact 把单次上下文控制在 272k 以内。' },
    ],
    whenToChooseEn: [
      { option: 'Choose Claude Opus 5.6 ($100 Max / $200 Ultra)', reason: 'You feed 300k–800k repository contexts without wanting a 2x repricing cliff, and want leading Terminal-Bench 4.1 (73.0%) reliability without 5-hour session lockouts on Ultra.' },
      { option: 'Choose Claude Sonnet 5.6 or Gemini Helium', reason: 'You want frontier-grade daily IDE coding and parallel subagent execution at one-fourth to one-fifth of Astra API rates (pair with DeepSeek V4.1 Flash off-peak at $0.15/$0.60 for CI).' },
      { option: 'Choose OpenAI GPT-6.3 Astra', reason: 'You rely on Persistent Mode multi-hour autonomous runs, large-scale code migrations (89.6% Vals v1.1), or native audio/video perception—and keep prompts compacted below 272k tokens.' },
    ],
    toolPathZh: '/calculator/team-budget/',
    toolPathEn: '/en/calculator/team-budget/',
    toolLabelZh: '打开团队席位 + Token 联合预算计算器 →',
    toolLabelEn: 'Open Team Seat + Token Budget Calculator →',
    faqZh: [
      { q: 'Claude Ultra ($200) 和 Claude Max ($100) 在 2026 年 12 月的真实区别是什么？', a: '$100 Max 提供 5 倍于 Pro 的用量上限并附赠 $100 API 平台额度（仍受 5 小时滑动窗口与周上限约束）；$200 Ultra 提供 10 倍于 Pro 的周用量上限、附赠 $200 API 平台额度，并对通过验证的账号移除了 5 小时滑动窗口限制（保留每周总上限保护）。' },
      { q: '为什么 GPT-6.3 Astra 在长代码仓重构时 API 账单会突然从 $1,199 跳到 $2,178？', a: '因为 GPT-6.3 Astra 在 272,000 输入 Token 处设有整单重计价悬崖：一旦单次请求输入超过 272k，整笔请求全部按输入 $16/1M（2倍）、缓存读 $0.80/1M（2倍）、输出 $60/1M（1.5倍）计费。在 550M/月（85% 缓存、2% 输出）负载下，账单会从 $1,199.00 直接跳到 $2,178.00。' },
      { q: 'Gemini Helium 的五档思考（minimal 到 xhigh）怎么影响实际费用？', a: 'Gemini Helium 的 1,048,576 窗口由输入、思考块和输出共享（默认最大输出 65,536），且所有内部推理 Token 均按 $7.50/1M 的输出单价计费（尽管其思考 Token 消耗已比上代 Hydrogen 降低 40% 以上）。日常代码检索与简单编辑建议固定在 low 或 medium，仅在复杂架构排障时开 high 或 xhigh。' },
      { q: '既有本地 24GB 显卡或 36GB+ Mac，怎么和 Opus 5.6 / Astra 搭配最省钱？', a: '可在本地用 llama.cpp 部署 Apache 2.0 开源的 Qwen4-35B-A3B（UD-IQ4_XS 量化 + 20B Engram 系统内存 mmap，DeepSWE v1.1 达 61.8），承接高频仓库扫描、单测骨架生成与离线脚本，把云端订阅配额集中留给最核心的跨文件重构。' },
    ],
    faqEn: [
      { q: 'What is the exact difference between Claude Max ($100) and Claude Ultra ($200) in December 2026?', a: 'Claude Max ($100/mo) provides 5x Pro usage plus $100 in API platform credits under standard 5-hour rolling and weekly windows. Claude Ultra ($200/mo) provides 10x Pro weekly usage, $200 in API credits, and removes the 5-hour rolling session limit for verified accounts while keeping a weekly ceiling.' },
      { q: 'Why does a 550M-token/month GPT-6.3 Astra workload jump from $1,199 to $2,178 past 272k context?', a: 'GPT-6.3 Astra enforces a non-marginal 272,000-input-token cliff. Crossing 272k reprices the entire request from $8.00/$0.40/$40.00 to $16.00/$0.80/$60.00 per million tokens (2x input/cache, 1.5x output). On 550M monthly tokens (85% cache, 13% fresh input, 2% output), monthly spend jumps from $1,199.00 to $2,178.00.' },
      { q: 'How do Gemini Helium thinking levels (minimal to xhigh) affect token bills?', a: 'Gemini Helium shares its 1,048,576 context window across input, thinking, and output (65,536 max output) and bills internal reasoning tokens at its $7.50/1M output rate. Even though Helium uses over 40% fewer reasoning tokens than Hydrogen, pinning routine edits to low or medium effort prevents unnecessary output-tier charges.' },
      { q: 'Can I pair a local open-weight model with Opus 5.6 or GPT-6.3 Astra to preserve quota windows?', a: 'Yes. Teams with a 24GB GPU or 36GB+ Apple Silicon Mac increasingly run Apache 2.0 Qwen4-35B-A3B locally (UD-IQ4_XS + host RAM mmap for its 20B Engram table, scoring 61.8 on DeepSWE v1.1) for repo indexing and unit-test scaffolding, saving cloud quota windows for hard multi-module architecture changes.' },
    ],
    citations: [
      { labelZh: 'Anthropic — Claude Opus 5.6 & Sonnet 5.6 官方发布说明与 API 定价文档（2026-12-21）', labelEn: 'Anthropic — Claude Opus 5.6 & Sonnet 5.6 Release & API Pricing Docs (2026-12-21)', url: 'https://www.anthropic.com/pricing' },
      { labelZh: 'OpenAI — GPT-6.3 Astra 发布说明与 272k 上下文阶梯定价表（2026-12-11）', labelEn: 'OpenAI — GPT-6.3 Astra Release & 272k Tiered API Pricing (2026-12-11)', url: 'https://openai.com/api/pricing/' },
      { labelZh: 'Google DeepMind — Gemini Helium 模型规格与 AI Studio 定价（2026-12-18）', labelEn: 'Google DeepMind — Gemini Helium Specs & AI Studio Pricing (2026-12-18)', url: 'https://ai.google.dev/pricing' },
      { labelZh: 'DeepSeek — DeepSeek-V4.1-Flash (1214) 错峰与标准 API 定价文档', labelEn: 'DeepSeek — DeepSeek-V4.1-Flash (1214) Peak & Off-Peak API Pricing', url: 'https://api-docs.deepseek.com/quick_start/pricing/' },
      { labelZh: 'T Salon — Qwen4-35B-A3B 本地 GGUF 显存与 20B Engram 内存算账指南', labelEn: 'T Salon — Qwen4-35B-A3B Local GGUF, VRAM & 20B Engram Sizing Guide', url: 'https://www.tsalon.tech/articles/qwen4-35b-a3b-gguf-vram-engram-guide/', urlEn: 'https://www.tsalon.tech/en/articles/qwen4-35b-a3b-gguf-vram-engram-guide/' },
    ],
  },
];
