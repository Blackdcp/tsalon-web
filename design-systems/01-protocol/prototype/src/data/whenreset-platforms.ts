export interface StaticPlatformSpec {
  slug: 'antigravity' | 'copilot' | 'kimi' | 'windsurf' | 'deepseek';
  nameZh: string;
  nameEn: string;
  badge: string;
  clockType: 'midnight-pt' | 'monthly-utc' | 'midnight-cn' | 'billing-30d' | 'offpeak-utc';
  titleZh: string;
  titleEn: string;
  seoTitleZh: string;
  seoTitleEn: string;
  descZh: string;
  descEn: string;
  directAnswerZh: string;
  directAnswerEn: string;
  resetRuleZh: string;
  resetRuleEn: string;
  tiers: Array<{
    planZh: string;
    planEn: string;
    priceZh: string;
    priceEn: string;
    quotaZh: string;
    quotaEn: string;
    resetZh: string;
    resetEn: string;
  }>;
  evidenceZh: string;
  evidenceEn: string;
  relatedErrorSlug: string;
  relatedCompareSlug: string;
  faqZh: Array<{ q: string; a: string }>;
  faqEn: Array<{ q: string; a: string }>;
}

export const STATIC_WHENRESET_PLATFORMS: Record<StaticPlatformSpec['slug'], StaticPlatformSpec> = {
  antigravity: {
    slug: 'antigravity',
    nameZh: 'Google Antigravity & AI Studio',
    nameEn: 'Google Antigravity & AI Studio',
    badge: 'PER-MODEL QUOTA + DAILY MIDNIGHT PT',
    clockType: 'midnight-pt',
    titleZh: 'Google Antigravity 与 AI Studio 额度重置时间、第三方模型配额池与倒计时',
    titleEn: 'Google Antigravity & AI Studio Quota Reset Time, Per-Model Pools & Countdown',
    seoTitleZh: 'Antigravity 额度重置时间与第三方配额池规则 | T Salon WhenReset',
    seoTitleEn: 'Google Antigravity Quota Reset Time & 429 Tracker | T Salon',
    descZh: '查询 Google Antigravity IDE 与 AI Studio Free Tier 的每日太平洋午夜（北京时间 15:00/16:00）RPD 清零倒计时、按模型独立 5 小时配额池及 third-party quota reached 429 排障。',
    descEn: 'Live countdown to Google Antigravity and AI Studio daily Midnight PT reset (15:00 PDT / 16:00 PST UTC+8), per-model 5-hour quota buckets, and third-party 429 fallback rules.',
    directAnswerZh: 'Google Antigravity 采用按模型独立隔离配额池：第三方模型（如 Claude/GPT）通常按约 5 小时滚动窗口独立计量，触发 RESOURCE_EXHAUSTED (429): third-party quota reached 时切回原生 Gemini / Flash 即可秒级继续；AI Studio 与 Gemini 每日 RPD 固定在太平洋午夜 00:00 PT（北京时间夏令时 15:00 / 冬令时 16:00）清零。',
    directAnswerEn: 'Google Antigravity isolates quotas per model family: third-party models run on independent ~5-hour rolling buckets (so hitting third-party quota reached never blocks native Gemini/Flash), while Google AI Studio and Gemini CLI daily RPD caps reset at Midnight Pacific Time (15:00 PDT / 16:00 PST UTC+8).',
    resetRuleZh: '每日太平洋午夜 00:00 PT 清零 RPD + 按模型 5h 滚动桶',
    resetRuleEn: 'Daily 00:00 PT RPD refresh + per-model ~5h rolling buckets',
    tiers: [
      {
        planZh: 'Antigravity Free / Preview',
        planEn: 'Antigravity Free / Preview',
        priceZh: '$0',
        priceEn: '$0',
        quotaZh: '按模型分池体验额度（Gemini Pro / Flash / 第三方独立计算）',
        quotaEn: 'Per-model preview pools (Gemini Pro, Flash, and third-party isolated)',
        resetZh: '约 5 小时滚动 + 每日 00:00 PT 刷新',
        resetEn: '~5h rolling buckets + daily 00:00 PT refresh',
      },
      {
        planZh: 'Google AI Pro',
        planEn: 'Google AI Pro',
        priceZh: '$19.99 / mo',
        priceEn: '$19.99 / mo',
        quotaZh: '更高阶 Gemini 与 Antigravity 代理额度 + 长上下文高优池',
        quotaEn: 'Expanded Gemini & Antigravity agent buckets + long-context priority',
        resetZh: '按模型滚动刷新 + 每日 00:00 PT 清零',
        resetEn: 'Per-model rolling refresh + daily Midnight PT',
      },
      {
        planZh: 'Google AI Ultra',
        planEn: 'Google AI Ultra',
        priceZh: 'Enterprise / Ultra 档',
        priceEn: 'Enterprise / Ultra Tier',
        quotaZh: '最高档全模型并发配额与重度多代理工作流容量',
        quotaEn: 'Highest multi-agent throughput and expanded model caps',
        resetZh: '最高优先级动态池 + 每日 00:00 PT',
        resetEn: 'Priority pools + daily Midnight PT',
      },
      {
        planZh: 'Google AI Studio Free API',
        planEn: 'Google AI Studio Free API',
        priceZh: '$0 (免费层)',
        priceEn: '$0 (Free Tier)',
        quotaZh: '按项目 & 单模型独立计 RPM / TPM / 每日 RPD',
        quotaEn: 'Per-project & per-model RPM / TPM / daily RPD caps',
        resetZh: 'RPM 60 秒恢复；RPD 严格于 00:00 PT 清零',
        resetEn: 'RPM recovers in 60s; RPD resets strictly at Midnight PT',
      },
    ],
    evidenceZh: '公开证据：Midnight PT 每日 RPD 清零、按模型分池隔离及 resets in 4h59m 第三方窗口已实测确认。未知边界：Google 对 Antigravity 第三方模型单周期的精确 Token 阈值随服务端容量动态调整，未公示固定数字。',
    evidenceEn: 'Public evidence: Midnight PT daily RPD resets, per-model bucket isolation, and ~5-hour third-party windows are verified. Unknowns: Exact token ceilings inside Antigravity preview/Pro buckets vary dynamically with server load.',
    relatedErrorSlug: 'antigravity-429-third-party-quota-reached',
    relatedCompareSlug: 'antigravity-vs-codex',
    faqZh: [
      { q: 'Antigravity 有类似 Codex 的“重置卡”吗？', a: 'Antigravity 目前没有手动核销的重置卡机制，而是靠按模型独立配额池 + 5 小时滚动恢复 + 每日太平洋午夜清零来保障连续可用性。' },
      { q: '为什么北京时间下午 3 点没刷新，要等到 4 点？', a: '每年 11 月初到次年 3 月中旬北美处于冬令时（PST，UTC-8），太平洋午夜 00:00 对应北京时间 16:00；夏令时期间（PDT，UTC-7）才对应 15:00。' },
    ],
    faqEn: [
      { q: 'Does Google Antigravity issue Reset Cards like OpenAI Codex?', a: 'No. Antigravity relies on isolated per-model rolling pools plus predictable daily Midnight PT refreshes rather than occasional manual vouchers.' },
      { q: 'What should I do when Antigravity returns 429 third-party quota reached?', a: 'Switch your model picker to native Gemini Pro or Flash immediately—their buckets are isolated from third-party quota limits.' },
    ],
  },
  copilot: {
    slug: 'copilot',
    nameZh: 'GitHub Copilot (AI Credits)',
    nameEn: 'GitHub Copilot (AI Credits)',
    badge: 'MONTHLY 1ST UTC RESET · PREMIUM REQUESTS',
    clockType: 'monthly-utc',
    titleZh: 'GitHub Copilot AI Credits 与 Premium Requests 重置时间、倍率表与月度倒计时',
    titleEn: 'GitHub Copilot AI Credits & Premium Requests Reset Countdown & Rules',
    seoTitleZh: 'GitHub Copilot AI Credits 额度何时重置与倍率表 | T Salon WhenReset',
    seoTitleEn: 'GitHub Copilot AI Credits Reset Countdown & Limits | T Salon',
    descZh: '查询 GitHub Copilot（Free / Pro / Pro+ / Business / Enterprise）每月初 UTC 00:00（北京时间 1 日 08:00）Premium Requests 与 AI Credits 刷新倒计时及模型倍率省额技巧。',
    descEn: 'Live countdown to GitHub Copilot’s monthly Premium Requests & AI Credits reset (1st of each month, 00:00 UTC), tier allowances, model multipliers, and overage billing controls.',
    directAnswerZh: 'GitHub Copilot 的月度包含 Premium Requests / AI Credits 统一在每月 1 日 00:00 UTC（北京时间每月 1 日 08:00）重置（或在 GitHub Billing 页面显示的专属账单日清零），未用完点数不结转下月。套餐内的基础包含模型（Included models）不消耗高阶点数。',
    directAnswerEn: 'GitHub Copilot monthly Premium Requests / AI Credits reset on the 1st of each month at 00:00 UTC (08:00 UTC+8) (or the exact billing date shown in GitHub Billing), and unused credits do not roll over. Included base models remain available at 0x multiplier.',
    resetRuleZh: '每月 1 日 00:00 UTC（北京时间 08:00）统一清零重算',
    resetRuleEn: '1st of every month at 00:00 UTC (unused credits do not roll over)',
    tiers: [
      { planZh: 'Copilot Free', planEn: 'Copilot Free', priceZh: '$0', priceEn: '$0', quotaZh: '月度基础补全 + 少量免费对话/Premium 体验额度', quotaEn: 'Monthly base completions + limited free chat & premium allowance', resetZh: '每月 1 日 00:00 UTC', resetEn: '1st of month 00:00 UTC' },
      { planZh: 'Copilot Pro', planEn: 'Copilot Pro', priceZh: '$10 / mo', priceEn: '$10 / mo', quotaZh: '无限基础补全与包含模型 + 300 次/月 Premium Requests', quotaEn: 'Unlimited included models + 300 Premium Requests / mo', resetZh: '每月 1 日 00:00 UTC（可开按量溢出）', resetEn: '1st of month 00:00 UTC (metered overage optional)' },
      { planZh: 'Copilot Pro+', planEn: 'Copilot Pro+', priceZh: '$39 / mo', priceEn: '$39 / mo', quotaZh: '1,500 次/月 Premium Requests + 全系前沿模型高倍率池', quotaEn: '1,500 Premium Requests / mo + full frontier model catalog', resetZh: '每月 1 日 00:00 UTC', resetEn: '1st of month 00:00 UTC' },
      { planZh: 'Business / Enterprise', planEn: 'Business / Enterprise', priceZh: '$19 / $39 / seat', priceEn: '$19 / $39 / seat', quotaZh: '300 / 1,000 次每人每月 + 组织级超额预算上限管控', quotaEn: '300 / 1,000 per seat/mo + org-level overage budget caps', resetZh: '每月 1 日 00:00 UTC', resetEn: '1st of month 00:00 UTC' },
    ],
    evidenceZh: '公开证据：GitHub 官方文档明确公示每月 1 日 00:00 UTC 重置、300/1000/1500 档位与模型倍率计费。未知边界：部分企业 AI Credits 扩容包与预览版 Cloud Agent 计费倍率会随新模型上线动态调整。',
    evidenceEn: 'Public evidence: GitHub documents the 1st-of-month 00:00 UTC reset, 300/1,000/1,500 tier allowances, and per-model multipliers. Unknowns: Preview Cloud Agent multipliers and custom enterprise credit packs evolve with new model launches.',
    relatedErrorSlug: 'github-copilot-ai-credits-reset-limit',
    relatedCompareSlug: 'claude-code-vs-codex-vs-cursor-vs-antigravity',
    faqZh: [
      { q: 'Copilot 设置里显示 305 / 12,800 AI credits resets in 18 days 怎么省着用？', a: '用剩余点数除以剩余天数定出日预算，同时在聊天框里把简单问答切回 0x 包含模型，只把高倍率推理模型留给跨文件重构。' },
    ],
    faqEn: [
      { q: 'How do I avoid burning through GitHub Copilot AI Credits early in the month?', a: 'Use 0x included models for standard edits and autocomplete, and reserve high-multiplier reasoning models and Copilot Cloud Agent runs for complex multi-file issues.' },
    ],
  },
  kimi: {
    slug: 'kimi',
    nameZh: 'Kimi (Moonshot AI)',
    nameEn: 'Kimi (Moonshot AI)',
    badge: 'DAILY UTC+8 RESET · API & MEMBERSHIP',
    clockType: 'midnight-cn',
    titleZh: 'Kimi（月之暗面）每日额度重置时间、长上下文与 API 限流规则查询',
    titleEn: 'Kimi (Moonshot AI) Quota Reset Schedule, Daily Refresh & API Limits',
    seoTitleZh: 'Kimi 额度几点重置？每日刷新倒计时与限流规则 | T Salon WhenReset',
    seoTitleEn: 'Kimi AI Quota Reset Time & API Rate Limits | T Salon WhenReset',
    descZh: '查询 Kimi 网页/App 免费与会员高峰优先额度刷新节奏、每日北京时间 00:00 (UTC+8) 周期倒计时，以及 Moonshot API RPM/TPM 阶梯速率规则。',
    descEn: 'Check Kimi (Moonshot AI) daily Beijing midnight (00:00 UTC+8) refresh countdown, consumer priority quota rules, and Moonshot API tier RPM/TPM limits.',
    directAnswerZh: 'Kimi 的每日活动与常规日度权益一般锚定北京时间每日 00:00（UTC+8）刷新；高峰期重度推理/长文档对话可能触发动态短时并发限流（通常等待数分钟至数小时滚动释放），Moonshot 开放平台 API 则按充值累计等级实时执行每分钟 RPM / TPM 令牌桶限制。',
    directAnswerEn: 'Kimi daily usage allowances anchor to 00:00 Beijing Time (UTC+8), while peak-hour deep-reasoning or long-document bursts may trigger short rolling cooldowns. Moonshot API enforces per-minute RPM/TPM token buckets scaled by cumulative account tier.',
    resetRuleZh: '北京时间每日 00:00 (UTC+8) 日度刷新 + API 60 秒令牌桶',
    resetRuleEn: 'Daily 00:00 UTC+8 refresh + 60-second API RPM/TPM buckets',
    tiers: [
      { planZh: 'Kimi Free (Web / App)', planEn: 'Kimi Free (Web / App)', priceZh: '免费 / $0', priceEn: 'Free ($0)', quotaZh: '常规长上下文对话免费；深度思考/生图/高峰期受动态并发与日度池约束', quotaEn: 'Free long-context chat; deep-thinking and peak bursts subject to dynamic daily/short caps', resetZh: '短时滚动 + 北京时间 00:00 日刷新', resetEn: 'Rolling cooldown + 00:00 UTC+8 daily' },
      { planZh: 'Kimi 会员 / 算力加油包', planEn: 'Kimi Membership / Boost Packs', priceZh: '按档位订阅', priceEn: 'Tiered subscription', quotaZh: '高峰期免排队与扩展深度推理、代码/研究任务配额', quotaEn: 'Peak-hour priority + expanded deep reasoning and coding/research runs', resetZh: '按账单周期与日度池刷新', resetEn: 'Billing cycle + daily refresh' },
      { planZh: 'Moonshot API (Tier 0–5)', planEn: 'Moonshot API (Tier 0–5)', priceZh: '按 Token 计费', priceEn: 'Pay-as-you-go API', quotaZh: '按累计充值金额提升并发数、RPM 与 TPM，支持 Context Caching', quotaEn: 'Concurrency, RPM, and TPM scale with recharge tier; supports context caching', resetZh: '每分钟连续补充令牌桶', resetEn: 'Continuous 60-second bucket refill' },
    ],
    evidenceZh: '公开证据：Moonshot API 阶梯并发/RPM/TPM 与 Context Caching 规则见官方开放平台文档。未知边界：Kimi 消费端高峰期深度思考的动态限流阈值不对外固定公示。',
    evidenceEn: 'Public evidence: Moonshot API tier RPM/TPM and context caching are documented publicly. Unknowns: Consumer web/app peak-hour throttling thresholds adjust dynamically with traffic.',
    relatedErrorSlug: 'prompt-cache-miss-high-cost',
    relatedCompareSlug: 'sonnet-vs-codex-vs-deepseek-vs-gemini-coding-cost',
    faqZh: [
      { q: 'Kimi 提示当前提问人数过多或额度用完，要等到凌晨 0 点吗？', a: '如果是高峰并发提示通常只需等几分钟或切非高峰时段；如果是深度研究/专属功能日度次数耗尽，则在北京时间次日 00:00 刷新。' },
    ],
    faqEn: [
      { q: 'Does Kimi reset at Beijing midnight (00:00 UTC+8)?', a: 'Daily feature allowances typically refresh at 00:00 UTC+8, while peak concurrency throttles lift within minutes as traffic subsides.' },
    ],
  },
  windsurf: {
    slug: 'windsurf',
    nameZh: 'Windsurf (Cascade Credits)',
    nameEn: 'Windsurf (Cascade Credits)',
    badge: '30-DAY BILLING CYCLE · PROMPT CREDITS',
    clockType: 'billing-30d',
    titleZh: 'Windsurf Prompt Credits 额度重置周期、倍率消耗与防超额控速指南',
    titleEn: 'Windsurf Prompt Credits Reset Cycle, Model Multipliers & Pacing Guide',
    seoTitleZh: 'Windsurf Prompt Credits 额度重置规则与省额指南 | T Salon WhenReset',
    seoTitleEn: 'Windsurf Prompt Credits Reset Cycle & Quota Guide | T Salon',
    descZh: '详解 Windsurf（Free / Pro / Teams）按 30 天个人账单周期重置的 Prompt Credits 计费规则、Cascade 多步工具调用扣减逻辑与零溢价控速策略。',
    descEn: 'Understand Windsurf Free, Pro, and Teams monthly Prompt Credits reset cycles, Cascade model multipliers, and daily pacing strategies to avoid mid-month add-on charges.',
    directAnswerZh: 'Windsurf 采用个人 30 天账单周期一次性刷新 Prompt Credits（无 5 小时硬锁死）：普通 Tab 补全无限，但使用 Cascade Agent 调用高阶模型会按模型倍率扣除 Credits；未用完的套餐包含点数通常在账单日重置（单独加购的 Add-on Credits 按平台规则顺延）。',
    directAnswerEn: 'Windsurf refreshes included Prompt Credits once per individual 30-day billing cycle (no 5-hour lockout). Standard Tab completions stay unlimited while Cascade Agent turns deduct credits by model multiplier.',
    resetRuleZh: '按个人订阅账单日每 30 天重置套餐 Prompt Credits',
    resetRuleEn: 'Resets every 30 days on your individual subscription billing date',
    tiers: [
      { planZh: 'Windsurf Free', planEn: 'Windsurf Free', priceZh: '$0', priceEn: '$0', quotaZh: '25 Prompt Credits / 月 + 基础 Tab 补全', quotaEn: '25 Prompt Credits / mo + base Tab autocomplete', resetZh: '按注册日每 30 天重置', resetEn: 'Every 30 days from signup date' },
      { planZh: 'Windsurf Pro', planEn: 'Windsurf Pro', priceZh: '$15 / mo', priceEn: '$15 / mo', quotaZh: '500 Prompt Credits / 月 + 无限 SWE-1 Lite / 基础补全', quotaEn: '500 Prompt Credits / mo + unlimited base completions', resetZh: '个人账单日每 30 天重置（可购加量包）', resetEn: 'Every 30 days on billing date (add-on credits available)' },
      { planZh: 'Windsurf Teams', planEn: 'Windsurf Teams', priceZh: '$30 / user / mo', priceEn: '$30 / user / mo', quotaZh: '500 Prompt Credits / 人 / 月 + 团队集中计费与零数据留存', quotaEn: '500 Prompt Credits / seat / mo + centralized billing & ZDR', resetZh: '按组织账单日每 30 天重置', resetEn: 'Every 30 days on org billing date' },
    ],
    evidenceZh: '公开证据：Windsurf 官方定价页明确公示 $15 Pro（500 Credits）与 30 天账单周期重置。未知边界：新上线第三方旗舰模型（如最新 Claude/GPT 版本）的 Cascade 扣点倍率会随上游 API 定价不定期更新。',
    evidenceEn: 'Public evidence: Windsurf publishes $15 Pro (500 Credits) and 30-day billing-cycle resets. Unknowns: Specific Cascade credit multipliers for newly released frontier models update periodically.',
    relatedErrorSlug: 'cursor-fast-requests-exhausted',
    relatedCompareSlug: 'cursor-500-fast-requests-vs-claude-5-hour-window',
    faqZh: [
      { q: 'Windsurf 500 Credits 和 Cursor 500 Fast Requests 有什么区别？', a: '两者都按 30 天账单周期 500 点包干，Windsurf Pro 月费更低（$15 vs $20）且支持加购灵活 Credits，但在重度调用多倍率前沿模型时同样需要按 ~20 点/工作日控速。' },
    ],
    faqEn: [
      { q: 'How do Windsurf’s 500 Prompt Credits compare with Cursor’s 500 Fast Requests?', a: 'Both operate on a 30-day 500-unit monthly allowance; Windsurf Pro starts at $15/mo with flexible add-on credits, and both benefit from pacing around ~20 units per working day.' },
    ],
  },
  deepseek: {
    slug: 'deepseek',
    nameZh: 'DeepSeek API & Off-Peak',
    nameEn: 'DeepSeek API & Off-Peak',
    badge: 'NO 5H LOCKOUT · DAILY 16:30 UTC OFF-PEAK DISCOUNT',
    clockType: 'offpeak-utc',
    titleZh: 'DeepSeek API 限流规则、每日错峰半价时段倒计时与缓存省钱策略',
    titleEn: 'DeepSeek API Rate Limits, Daily Off-Peak Discount Countdown & Cache Pricing',
    seoTitleZh: 'DeepSeek API 错峰优惠时段倒计时与无硬限流规则 | T Salon WhenReset',
    seoTitleEn: 'DeepSeek API Off-Peak Discount Countdown & Rate Limits | T Salon',
    descZh: '实时查看 DeepSeek API 每日错峰优惠时段（UTC 16:30–00:30，对应北京时间 00:30–08:30）倒计时、无固定 RPM 硬限制机制、Context Caching 命中价及月度编码成本基准。',
    descEn: 'Live countdown to DeepSeek API’s daily off-peak discount window (16:30–00:30 UTC), dynamic load-shedding behavior, automatic prefix caching rates, and monthly coding cost math.',
    directAnswerZh: 'DeepSeek 官方 API 不设传统的固定 RPM/TPM 硬上限或 5 小时锁死（高负载时以流式排队/空行保活替代直接 429），并内置自动磁盘前缀缓存（缓存命中低至约 1/10–1/4 价格）。若批量跑评测或夜间重构，可锁定每日 UTC 16:30–00:30（北京时间 00:30–08:30） 的错峰窗口压低成本。',
    directAnswerEn: 'DeepSeek’s official API does not impose rigid per-minute RPM/TPM lockouts or 5-hour caps (queueing gently under peak load instead) and includes automatic prefix caching. Batch jobs and evals can also track the 16:30–00:30 UTC daily off-peak window.',
    resetRuleZh: '无 5h/7d 硬锁死 · 每日错峰参考窗口 16:30–00:30 UTC（北京 00:30–08:30）',
    resetRuleEn: 'No 5h/7d lockout · Daily off-peak reference 16:30–00:30 UTC',
    tiers: [
      { planZh: 'DeepSeek Chat / V3 / V4 Flash', planEn: 'DeepSeek Chat / V3 / V4 Flash', priceZh: '按量 API（极低单价）', priceEn: 'Pay-as-you-go API (Ultra-low)', quotaZh: '无硬性 RPM/TPM 封顶，自带自动 Context Caching', quotaEn: 'No rigid RPM/TPM ceiling; automatic prefix context caching', resetZh: '按余额扣费，无周期重置等待', resetEn: 'Balance-metered; zero lockout waits' },
      { planZh: 'DeepSeek Reasoner (R1)', planEn: 'DeepSeek Reasoner (R1)', priceZh: '按量 API', priceEn: 'Pay-as-you-go API', quotaZh: '含思维链输出计费，适合作为高性价比复杂推理备用通道', quotaEn: 'Includes reasoning output billing; ultra-low-cost reasoning fallback', resetZh: '无 5 小时窗口锁死', resetEn: 'No 5-hour lockout' },
      { planZh: 'DeepSeek Web / App', planEn: 'DeepSeek Web / App', priceZh: '免费 / $0', priceEn: 'Free ($0)', quotaZh: '免费日常对话，高峰期可能提示“服务器繁忙请稍后再试”', quotaEn: 'Free web/app chat; peak hours may show temporary server-busy pauses', resetZh: '高峰回落即自动恢复', resetEn: 'Recovers automatically as load drops' },
    ],
    evidenceZh: '公开证据：DeepSeek 开放平台文档明确说明“不设固定速率限制”、自动 Context Caching 及错峰定价机制。未知边界：具体新模型（如 V4.x 系列）的错峰折扣比例以当日 DeepSeek 官方 Pricing 页面公告为准。',
    evidenceEn: 'Public evidence: DeepSeek API docs explicitly state no fixed rate limit, automatic context caching, and off-peak pricing windows. Unknowns: Exact discount percentages on newly released model revisions are governed by the live DeepSeek pricing page.',
    relatedErrorSlug: 'prompt-cache-miss-high-cost',
    relatedCompareSlug: 'sonnet-vs-codex-vs-deepseek-vs-gemini-coding-cost',
    faqZh: [
      { q: '为什么很多重度开发者把 DeepSeek API 作为 Claude / Codex 触顶时的常备兜底？', a: '因为 DeepSeek API 没有 5 小时和 7 天硬锁死，且 85% 缓存命中下跑完一整月 5.5 亿 Token 也只需约 $65，非常适合承接单测生成、日志分析与周限额应急。' },
    ],
    faqEn: [
      { q: 'Why do developers keep DeepSeek API configured as a Claude/Codex fallback?', a: 'Because there is no 5-hour or 7-day lockout, and even a full 550M tokens/month workload at 85% cache hit costs ~$65—making it ideal for test generation and cap overflow.' },
    ],
  },
};
