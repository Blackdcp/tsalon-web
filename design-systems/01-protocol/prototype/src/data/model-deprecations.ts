export type DeprecationProvider = 'openai' | 'anthropic' | 'google' | 'alibaba';
export type DeprecationStatus = 'upcoming' | 'retired';

export interface TokenPriceSpec {
  input: number;
  cacheRead: number;
  output: number;
  unitLabelZh?: string;
  unitLabelEn?: string;
}

export interface ModelDeprecationEntry {
  slug: string;
  provider: DeprecationProvider;
  providerLabel: string;
  platformZh: string;
  platformEn: string;
  platformJa: string;
  nameZh: string;
  nameEn: string;
  nameJa: string;
  legacyIds: string[];
  status: DeprecationStatus;
  deprecatedDate: string;
  shutdownDate: string; // ISO YYYY-MM-DD
  shutdownTimezoneNoteZh: string;
  shutdownTimezoneNoteEn: string;
  shutdownTimezoneNoteJa: string;
  replacementId: string;
  replacementAltIds: string[];
  legacyPricing: TokenPriceSpec;
  replacementPricing: TokenPriceSpec;
  pricingBasisNoteZh: string;
  pricingBasisNoteEn: string;
  costDeltaZh: string;
  costDeltaEn: string;
  costDeltaJa: string;
  directVerdictZh: string;
  directVerdictEn: string;
  breakingChangesZh: string[];
  breakingChangesEn: string[];
  breakingChangesJa: string[];
  beforeCode: string;
  afterCode: string;
  codeLang: string;
  officialDocLabel: string;
  officialDocUrl: string;
  verifiedAsOf: string;
  faqZh: { q: string; a: string }[];
  faqEn: { q: string; a: string }[];
}

export const DEPRECATIONS_VERIFIED_DATE = '2027-01-02';

export const MODEL_DEPRECATIONS: ModelDeprecationEntry[] = [
  {
    slug: 'openai-tts-1-and-gpt-4o-mini-tts',
    provider: 'openai',
    providerLabel: 'OpenAI',
    platformZh: 'OpenAI API (/v1/audio/speech)',
    platformEn: 'OpenAI API (/v1/audio/speech)',
    platformJa: 'OpenAI API (/v1/audio/speech)',
    nameZh: 'OpenAI tts-1 / tts-1-hd 与 gpt-4o-mini-tts 停服迁移指南',
    nameEn: 'OpenAI tts-1, tts-1-hd & gpt-4o-mini-tts Shutdown Migration Guide',
    nameJa: 'OpenAI tts-1 / gpt-4o-mini-tts 提供終了・移行ガイド',
    legacyIds: ['tts-1', 'tts-1-hd', 'gpt-4o-mini-tts', 'gpt-4o-mini-tts-2025-03-20', 'gpt-4o-mini-tts-2025-12-15'],
    status: 'upcoming',
    deprecatedDate: '2026-10-15',
    shutdownDate: '2027-01-06',
    shutdownTimezoneNoteZh: '2027-01-06（官方 API 计划下线日）',
    shutdownTimezoneNoteEn: '2027-01-06 (OpenAI API scheduled shutdown)',
    shutdownTimezoneNoteJa: '2027-01-06（OpenAI API 提供終了予定日）',
    replacementId: 'gpt-realtime-2.1-mini',
    replacementAltIds: ['gpt-audio-mini'],
    legacyPricing: { input: 15, cacheRead: 15, output: 30, unitLabelZh: '按 1M 字符/音频等效估算', unitLabelEn: 'est. per 1M chars/audio eq.' },
    replacementPricing: { input: 10, cacheRead: 2.5, output: 20, unitLabelZh: '按 Realtime 音频输出等效估算', unitLabelEn: 'est. Realtime audio eq.' },
    pricingBasisNoteZh: '旧版 tts-1 按字符计费（$15/$30 每百万字符），Realtime 音频流按音频 Token 计费，需用实际业务语音时长回放校准。',
    pricingBasisNoteEn: 'Legacy tts-1 bills per character ($15/$30 per 1M chars), while realtime audio models bill per audio token; replay real audio minutes to benchmark exact unit cost.',
    costDeltaZh: '非原地替换：必须从 /v1/audio/speech 迁往 Realtime / Audio 端点',
    costDeltaEn: 'Endpoint break: must migrate off legacy /v1/audio/speech to Realtime/Audio API',
    costDeltaJa: '破壊的変更：旧 /v1/audio/speech からのエンドポイント移行が必須',
    directVerdictZh: 'OpenAI 计划于 2027 年 1 月 6 日关闭 tts-1、tts-1-hd 与 gpt-4o-mini-tts。注意推荐替代模型 gpt-realtime-2.1-mini 无法直接跑在旧的 /v1/audio/speech 接口上，只改 model 字符串会直接报错。',
    directVerdictEn: 'OpenAI shuts down tts-1, tts-1-hd, and gpt-4o-mini-tts on January 6, 2027. Note that gpt-realtime-2.1-mini is NOT a drop-in swap on /v1/audio/speech—you must update both the endpoint and response audio decoding.',
    breakingChangesZh: [
      'gpt-realtime-2.1-mini 无法直接通过旧版 /v1/audio/speech REST 接口调用，必须迁移至 Realtime 或支持音频输出的 Responses/Chat Audio 接口',
      '流式音频帧格式与 voice 参数枚举值存在变化，原有 MP3/Opus 静态下载链路需改写封装层',
      '计费单位从「每百万字符」变为「输入文本 + 输出音频 Token」，长播报场景上线前需压测单分钟成本',
    ],
    breakingChangesEn: [
      'gpt-realtime-2.1-mini cannot be called directly on legacy /v1/audio/speech—endpoint refactoring is mandatory',
      'Streaming audio framing and voice presets differ from tts-1; batch MP3 download pipelines require adapter updates',
      'Billing shifts from per-character tiers to text input plus audio output tokens; benchmark per-minute audio spend before cutover',
    ],
    breakingChangesJa: [
      'gpt-realtime-2.1-mini は従来の /v1/audio/speech エンドポイントでは動作せず、エンドポイント改修が必須です',
      '音声ストリーム形式や voice パラメータ仕様が旧 tts-1 と異なります',
      '課金単位が文字数ベースから音声トークン課金へ変わるため事前試算が必要です',
    ],
    beforeCode: `// Legacy /v1/audio/speech (shuts down 2027-01-06)
const speech = await openai.audio.speech.create({
  model: "gpt-4o-mini-tts", // or "tts-1" / "tts-1-hd"
  voice: "alloy",
  input: "Order #4021 has shipped.",
});`,
    afterCode: `// Target audio-capable Responses / Realtime migration
const response = await openai.responses.create({
  model: "gpt-realtime-2.1-mini",
  modalities: ["audio"],
  audio: { voice: "alloy", format: "mp3" },
  input: "Order #4021 has shipped.",
});`,
    codeLang: 'ts',
    officialDocLabel: 'OpenAI Deprecations',
    officialDocUrl: 'https://platform.openai.com/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '只把 model 从 tts-1 改成 gpt-realtime-2.1-mini 能直接跑通吗？',
        a: '不能。OpenAI 官方说明 gpt-realtime-2.1-mini 不支持直接运行在旧版 /v1/audio/speech 端点上，必须同步迁移接口形态与音频解码逻辑。',
      },
      {
        q: '2027 年 1 月 6 日之后继续调用 tts-1 会返回什么？',
        a: '接口将返回模型不可用 / 404 错误，所有依赖在线语音合成的业务会中断，建议提前切流并保留降级缓存音频。',
      },
    ],
    faqEn: [
      {
        q: 'Can I simply replace tts-1 with gpt-realtime-2.1-mini on /v1/audio/speech?',
        a: 'No. OpenAI explicitly notes that gpt-realtime-2.1-mini cannot run directly on the legacy /v1/audio/speech endpoint; you must migrate to the newer audio/realtime API interface.',
      },
      {
        q: 'What happens to production calls to gpt-4o-mini-tts after January 6, 2027?',
        a: 'API requests fail with model-not-found/shutdown errors once the retirement cutover completes, so traffic must be migrated beforehand.',
      },
    ],
  },
  {
    slug: 'openai-gpt-4o-and-gpt-4-1',
    provider: 'openai',
    providerLabel: 'OpenAI',
    platformZh: 'OpenAI API（含关联微调模型）',
    platformEn: 'OpenAI API (incl. tied fine-tunes)',
    platformJa: 'OpenAI API（Fine-tune モデル含む）',
    nameZh: 'OpenAI GPT-4o 与 GPT-4.1 停服倒计时及替代迁移指南',
    nameEn: 'OpenAI GPT-4o & GPT-4.1 Shutdown Countdown and Migration Guide',
    nameJa: 'OpenAI GPT-4o / GPT-4.1 提供終了カウントダウン＆移行先ガイド',
    legacyIds: ['gpt-4o', 'gpt-4o-2024-08-06', 'gpt-4o-2024-11-20', 'gpt-4.1', 'gpt-4.1-2025-04-14'],
    status: 'upcoming',
    deprecatedDate: '2026-10-23',
    shutdownDate: '2027-01-14',
    shutdownTimezoneNoteZh: '2027-01-14（OpenAI API 官方停服日，关联微调同步停止推理）',
    shutdownTimezoneNoteEn: '2027-01-14 (OpenAI API shutdown; tied fine-tunes also lose inference)',
    shutdownTimezoneNoteJa: '2027-01-14（OpenAI API 終了・紐づく Fine-tune も推論停止）',
    replacementId: 'gpt-5.6-terra',
    replacementAltIds: ['gpt-5.4', 'gpt-6-terra', 'gpt-5.4-mini'],
    legacyPricing: { input: 2.5, cacheRead: 1.25, output: 10 },
    replacementPricing: { input: 2.0, cacheRead: 0.2, output: 12 },
    pricingBasisNoteZh: '以公开参考价对比：GPT-4o（$2.50 / $10）迁往 GPT-5.6 Terra（$2.00 / $12，90% 缓存读 $0.20）；高缓存业务综合账单可明显下降。',
    pricingBasisNoteEn: 'Comparing public reference rates: GPT-4o ($2.50/$10, 50% cache) to GPT-5.6 Terra ($2.00/$12, 90% cache read at $0.20) lowers total spend on high-cache agent loops.',
    costDeltaZh: '输入降价约 20%，缓存读直降 84%（$1.25 → $0.20/1M）',
    costDeltaEn: '~20% lower fresh input, 84% cheaper cached reads ($1.25 -> $0.20/1M)',
    costDeltaJa: '入力約20%減・キャッシュ読込84%減（$1.25→$0.20/1M）',
    directVerdictZh: 'GPT-4o 与 GPT-4.1 系列快照将于 2027 年 1 月 14 日正式停服，且基于这两个底座训练的微调模型也会失去常规推理支持。常规对话与工具调用建议迁至 gpt-5.6-terra 或 gpt-5.4，并同步把 Prompt Cache 前缀固定在系统提示词最上方。',
    directVerdictEn: 'GPT-4o and GPT-4.1 API snapshots shut down on January 14, 2027, and fine-tuned models based on them also lose standard inference support. Migrate general and tool-calling workloads to gpt-5.6-terra or gpt-5.4 and verify JSON Schema strictness.',
    breakingChangesZh: [
      '基于 gpt-4o / gpt-4.1 底座的自定义 Fine-tuned 模型会随底座同步失去常规推理支持，需重新基于新底座微调或切换专用企业容量',
      '若同时从旧 Chat Completions 迁往 Responses API，需检查 tool_calls 与 structured outputs 字段结构',
      'Prompt Cache 读折扣从 50% 提升至最高 90%，但要求静态系统提示与工具定义严格置顶不插入动态变量',
    ],
    breakingChangesEn: [
      'Fine-tuned models built on gpt-4o or gpt-4.1 base snapshots lose standard inference unless retrained on supported bases or moved to dedicated enterprise capacity',
      'Verify strict JSON Schema / structured output adherence and tool-calling arguments when upgrading to GPT-5.4/5.6/6.x',
      'Prefix cache discount improves up to 90%, provided static instructions and tool schemas remain pinned at the prompt start',
    ],
    breakingChangesJa: [
      'gpt-4o / gpt-4.1 ベースの Fine-tune モデルも推論停止となるため再学習または移行が必要です',
      'JSON Schema 厳格出力や Function Calling の引数フォーマットをステージングで再検証してください',
      'キャッシュ読込割引が最大90%へ向上しますが、静的システムプロンプトの先頭固定が前提です',
    ],
    beforeCode: `# Legacy GPT-4o / GPT-4.1 call (shuts down 2027-01-14)
resp = client.chat.completions.create(
    model="gpt-4o",  # or "gpt-4.1"
    messages=[{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": query}],
)`,
    afterCode: `# Target migration with pinned static prefix for 90% prompt caching
resp = client.responses.create(
    model="gpt-5.6-terra",  # budget option: "gpt-5.4-mini"
    instructions=SYSTEM_PROMPT,
    input=query,
)`,
    codeLang: 'python',
    officialDocLabel: 'OpenAI Deprecations',
    officialDocUrl: 'https://platform.openai.com/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '线上还有基于 GPT-4o 微调的专属模型，2027 年 1 月 14 日后还能调吗？',
        a: '按 OpenAI 规则，底座快照停服后，挂在该底座上的微调模型也会失去常规按量推理支持，必须在停服前导出训练数据在新底座重训，或联系企业客户经理评估专用容量方案。',
      },
      {
        q: '怎么快速排查代码库里有没有遗漏的即将停服的 OpenAI 模型 ID？',
        a: '可以程序化请求 GET /v1/models 读取每个模型的 shutdown_date 字段，并在 CI 里对 gpt-4o、gpt-4.1、tts-1 做静态 grep 拦截。',
      },
    ],
    faqEn: [
      {
        q: 'Will my fine-tuned GPT-4o or GPT-4.1 models keep running after January 14, 2027?',
        a: 'No. Fine-tuned models tied to deprecated base snapshots lose standard inference support at base shutdown unless migrated to newer base models or transitioned to dedicated enterprise capacity.',
      },
      {
        q: 'How can I audit our codebase for upcoming OpenAI shutdown dates automatically?',
        a: 'Query GET /v1/models programmatically to inspect the shutdown_date metadata field and enforce a CI grep check blocking legacy snapshot IDs.',
      },
    ],
  },
  {
    slug: 'qwen3-5-plus-dashscope',
    provider: 'alibaba',
    providerLabel: 'Alibaba Cloud',
    platformZh: '阿里云百炼 / DashScope',
    platformEn: 'Alibaba Cloud Model Studio (DashScope)',
    platformJa: 'Alibaba Cloud Model Studio (DashScope)',
    nameZh: '阿里云百炼 Qwen3.5 Plus 与 Qwen3.5-397B 下线倒计时及迁移指南',
    nameEn: 'Alibaba Cloud DashScope Qwen3.5-Plus & Qwen3.5-397B Retirement Guide',
    nameJa: 'Alibaba Cloud Qwen3.5-Plus / 397B 終了カウントダウン＆移行先',
    legacyIds: ['qwen3.5-plus', 'qwen3.5-plus-2026-02-15', 'qwen3.5-plus-2026-04-20', 'qwen3.5-397b-a17b'],
    status: 'upcoming',
    deprecatedDate: '2026-11-18',
    shutdownDate: '2027-01-19',
    shutdownTimezoneNoteZh: '2027-01-19 10:00（北京时间 UTC+8，已于 2026-11-18 停止新购）',
    shutdownTimezoneNoteEn: '2027-01-19 10:00 UTC+8 (new purchases closed 2026-11-18)',
    shutdownTimezoneNoteJa: '2027-01-19 11:00 JST（10:00 UTC+8・新規購入停止済）',
    replacementId: 'qwen3.8-flash',
    replacementAltIds: ['qwen4-max', 'qwen4-35b-a3b'],
    legacyPricing: { input: 0.4, cacheRead: 0.08, output: 1.2 },
    replacementPricing: { input: 0.15, cacheRead: 0.03, output: 0.6 },
    pricingBasisNoteZh: '折合美元参考估算；实际以阿里云百炼控制台人民币实时刊例价与对应地域资源包为准。',
    pricingBasisNoteEn: 'Estimated USD-equivalent rates for reference; verify exact RMB/USD regional rates in the Alibaba Cloud Model Studio console.',
    costDeltaZh: '高吞吐切 qwen3.8-flash 成本更低；复杂推理切 qwen4-max',
    costDeltaEn: 'Lower latency/cost on qwen3.8-flash; move complex reasoning to qwen4-max',
    costDeltaJa: 'qwen3.8-flash で低コスト・高速化、高度推論は qwen4-max へ移行',
    directVerdictZh: '阿里云百炼（DashScope）将于北京时间 2027 年 1 月 19 日 10:00 正式下线 qwen3.5-plus 系列快照与 qwen3.5-397b-a17b。临近下线前 QPM/TPM 限流会逐步收窄，切勿等到 1 月 19 日当天再切换。',
    directVerdictEn: 'Alibaba Cloud Model Studio (DashScope) retires qwen3.5-plus snapshots and qwen3.5-397b-a17b on January 19, 2027 at 10:00 UTC+8. QPM/TPM quotas progressively throttle ahead of shutdown—migrate to qwen3.8-flash or qwen4-max early.',
    breakingChangesZh: [
      '下线窗口前百炼平台会阶梯式下调旧模型的 QPM 与 TPM 上限，高并发业务会在正式停服前就先触发限流',
      '绑定旧型号的预付费资源包或 Coding/Token Plan 同步退场，未用完额度需通过工单申请退款或抵扣',
      '兼容 OpenAI SDK 协议的调用只需替换 model 字段，但需复测思考模式（enable_thinking）与 JSON 输出稳定性',
    ],
    breakingChangesEn: [
      'DashScope progressively tightens QPM/TPM limits before the final shutdown hour, so high-concurrency workloads hit throttling early',
      'Prepaid resource packs tied to retired SKUs sunset simultaneously; unused balances require a support ticket for refund',
      'OpenAI-compatible clients only need a model ID swap, though reasoning flags and JSON formatting should be re-validated',
    ],
    breakingChangesJa: [
      '終了日前に QPM/TPM 上限が段階的に引き下げられるため、早期の切り替えが安全です',
      '旧モデル紐づきのプリペイドパックは同時終了となり、残高返金はサポートチケット申請が必要です',
      'OpenAI 互換クライアントは model 名変更で移行可能ですが、JSON 出力と推論フラグの再テストを推奨します',
    ],
    beforeCode: `// DashScope OpenAI-compatible call (retires 2027-01-19 10:00 UTC+8)
const res = await client.chat.completions.create({
  model: "qwen3.5-plus",
  messages: [{ role: "user", content: prompt }],
});`,
    afterCode: `// Recommended DashScope successor
const res = await client.chat.completions.create({
  model: "qwen3.8-flash", // or "qwen4-max" for flagship reasoning
  messages: [{ role: "user", content: prompt }],
});`,
    codeLang: 'ts',
    officialDocLabel: 'Alibaba Cloud Model Studio Docs',
    officialDocUrl: 'https://www.alibabacloud.com/help/en/model-studio/',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: 'qwen3.5-plus 在 1 月 19 日下线后，百炼会不会自动帮我路由到新模型？',
        a: '不会。常规正式版模型下线后 HTTP 调用将直接报错失败（仅部分 preview 标记如 qwen4-max-preview 曾为 Token Plan 用户提供自动路由），务必主动修改代码中的 model 参数。',
      },
      {
        q: '如果本地私有化想平替 Qwen3.5-397B，现在选什么最合适？',
        a: '可以参考本站的 Qwen4-35B-A3B 本地部署与 GGUF 显存指南，评估新一代激活参数更小、推理显存门槛更低的开源架构。',
      },
    ],
    faqEn: [
      {
        q: 'Will DashScope automatically reroute qwen3.5-plus calls after January 19, 2027?',
        a: 'No. Retired production endpoints return API errors after the sunset timestamp; update your model string explicitly before QPM pre-throttling begins.',
      },
      {
        q: 'What happens to unused prepaid resource packs for Qwen3.5?',
        a: 'Alibaba Cloud notes that prepaid packs tied to decommissioned models retire alongside the model, with refunds for unused balances handled via support tickets.',
      },
    ],
  },
  {
    slug: 'claude-opus-4-5',
    provider: 'anthropic',
    providerLabel: 'Anthropic',
    platformZh: 'Claude API（Anthropic 托管平台）',
    platformEn: 'Claude API (Anthropic-operated platforms)',
    platformJa: 'Claude API（Anthropic 運営プラットフォーム）',
    nameZh: 'Anthropic Claude Opus 4.5 停服倒计时与升级迁移指南',
    nameEn: 'Anthropic Claude Opus 4.5 Retirement Countdown and Migration Guide',
    nameJa: 'Anthropic Claude Opus 4.5 廃止カウントダウン＆移行先ガイド',
    legacyIds: ['claude-opus-4-5', 'claude-opus-4-5-20251101'],
    status: 'upcoming',
    deprecatedDate: '2026-11-23',
    shutdownDate: '2027-01-22',
    shutdownTimezoneNoteZh: '2027-01-22（Anthropic 原生 API 官方退场日）',
    shutdownTimezoneNoteEn: '2027-01-22 (Anthropic native API official retirement)',
    shutdownTimezoneNoteJa: '2027-01-22（Anthropic API 公式提供終了日）',
    replacementId: 'claude-opus-5-6',
    replacementAltIds: ['claude-opus-5-5', 'claude-sonnet-5-6'],
    legacyPricing: { input: 15, cacheRead: 1.5, output: 75 },
    replacementPricing: { input: 5, cacheRead: 0.5, output: 25 },
    pricingBasisNoteZh: 'Claude Opus 4.5 早期旗舰定价（$15/$75）对比 2026 年底 Opus 5.x 新一档位（$5/$25，90% 缓存读 $0.50），同等负载可省超 60%。',
    pricingBasisNoteEn: 'Comparing legacy Opus 4.5 ($15/$75) against late-2026 Opus 5.x pricing ($5/$25, 90% cached read at $0.50) yields >60% API savings on equivalent token volumes.',
    costDeltaZh: '输入/输出双降约 66%，90% 缓存读降至 $0.50/1M',
    costDeltaEn: '~66% lower input & output rates; cached reads drop to $0.50/1M',
    costDeltaJa: '入出力ともに約66%コスト削減・キャッシュ読込 $0.50/1M',
    directVerdictZh: 'Anthropic 已于 2026 年 11 月 23 日宣布废弃 claude-opus-4-5（含 20251101 快照），并于 2027 年 1 月 22 日正式关停原生 API。直接切换至 claude-opus-5-6（或成本更低的 claude-sonnet-5-6）不仅避免 404 断服，单价还显著更低。',
    directVerdictEn: 'Anthropic deprecated claude-opus-4-5 (including snapshot claude-opus-4-5-20251101) on November 23, 2026, with native API retirement on January 22, 2027. Upgrading to claude-opus-5-6 or claude-sonnet-5-6 avoids errors while sharply reducing per-token cost.',
    breakingChangesZh: [
      '仅 Anthropic 托管平台（原生 API、Claude Platform on AWS/Foundry）遵循 1 月 22 日时间线；第三方合作托管（如 AWS Bedrock / Vertex AI）可能有独立下线日程，请按实际端点核对',
      '若代码硬编码了 claude-opus-4-5-20251101 快照或旧版 extended thinking beta header，升级至 5.x 时需同步清理过期 beta 请求头',
      'Prompt Cache 断点标记（cache_control: ephemeral）在 5.x 仍保持 90% 读折扣，建议保留在工具定义与长系统指令末尾',
    ],
    breakingChangesEn: [
      'January 22, 2027 applies to Anthropic-operated endpoints; partner-managed platforms (Amazon Bedrock, Vertex AI) maintain independent lifecycle dates',
      'Remove hardcoded 20251101 snapshots and audit deprecated beta headers when switching to Claude 5.5/5.6',
      'Keep cache_control breakpoints pinned at the end of static tool schemas and system instructions to preserve 90% cache read savings',
    ],
    breakingChangesJa: [
      '2027年1月22日は Anthropic 公式 API 基準です（AWS Bedrock / Vertex AI は独自スケジュールの場合あり）',
      'ハードコードされた日付付きスナップショットと旧 beta ヘッダーを整理してください',
      'Prompt Cache（cache_control）の位置を維持することで90%割引を引き継げます',
    ],
    beforeCode: `# Legacy Claude Opus 4.5 (retires 2027-01-22 on Anthropic API)
msg = client.messages.create(
    model="claude-opus-4-5-20251101",
    max_tokens=4096,
    messages=[{"role": "user", "content": prompt}],
)`,
    afterCode: `# Recommended Claude 5.6 replacement (lower cost, longer lifecycle)
msg = client.messages.create(
    model="claude-opus-5-6",  # or "claude-sonnet-5-6" for daily coding
    max_tokens=4096,
    messages=[{"role": "user", "content": prompt}],
)`,
    codeLang: 'python',
    officialDocLabel: 'Anthropic Model Deprecations',
    officialDocUrl: 'https://platform.claude.ai/docs/en/about-claude/model-deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: 'Anthropic 停服一个正式模型通常会提前多久通知？',
        a: '按 Anthropic 官方生命周期政策，公开发布模型在正式退场前至少会提供 60 天提前预警期。',
      },
      {
        q: 'Claude Opus 4.5 迁到 Opus 5.6 后，需要重调提示词吗？',
        a: 'Messages API 接口结构完全兼容，主要需复查旧 beta header 与复杂 JSON/工具调用的边界用例，同时可参考本站 Claude Opus 5.6 vs GPT-6.3 Astra 对比页评估成本与效果。',
      },
    ],
    faqEn: [
      {
        q: 'How much notice does Anthropic provide before retiring public Claude models?',
        a: 'Anthropic provides at least 60 days advance notice on Anthropic-operated platforms before retiring publicly released models.',
      },
      {
        q: 'Does Amazon Bedrock retire Claude Opus 4.5 on the exact same day as Anthropic API?',
        a: 'Not necessarily. Partner-operated platforms such as Amazon Bedrock and Google Vertex AI publish their own independent retirement dates, which often extend past Anthropic native shutdowns.',
      },
    ],
  },
  {
    slug: 'gemini-3-6-and-3-7-flash',
    provider: 'google',
    providerLabel: 'Google Gemini',
    platformZh: 'Google Cloud Vertex AI',
    platformEn: 'Google Cloud Vertex AI',
    platformJa: 'Google Cloud Vertex AI',
    nameZh: 'Google Gemini 3.6 Flash 与 3.7 Flash 停服倒计时及迁移指南',
    nameEn: 'Google Gemini 3.6 Flash & 3.7 Flash Shutdown Migration Guide',
    nameJa: 'Google Gemini 3.6 / 3.7 Flash 終了カウントダウン＆移行先',
    legacyIds: ['gemini-3.6-flash', 'gemini-3.7-flash'],
    status: 'upcoming',
    deprecatedDate: '2026-11-28',
    shutdownDate: '2027-01-28',
    shutdownTimezoneNoteZh: '2027-01-28（Google Cloud Vertex AI 官方停服日）',
    shutdownTimezoneNoteEn: '2027-01-28 (Google Cloud Vertex AI shutdown date)',
    shutdownTimezoneNoteJa: '2027-01-28（Google Cloud Vertex AI 提供終了日）',
    replacementId: 'gemini-3.8-flash',
    replacementAltIds: ['gemini-3.8-pro'],
    legacyPricing: { input: 0.3, cacheRead: 0.075, output: 1.2 },
    replacementPricing: { input: 0.3, cacheRead: 0.075, output: 1.2 },
    pricingBasisNoteZh: 'Flash 系列同档平滑演进，实际以 Google AI Studio / Vertex AI 控制台当日阶梯单价与长上下文附加费为准。',
    pricingBasisNoteEn: 'Same-tier Flash line transition; confirm exact regional and long-context (>200K) pricing tiers in AI Studio or Vertex AI.',
    costDeltaZh: '同档位平滑切换，保持 Flash 低延迟与约 75% 缓存读折扣',
    costDeltaEn: 'Same-tier Flash swap preserving low latency and ~75% cached context discount',
    costDeltaJa: '同ランクの Flash 後継へスムーズ移行（キャッシュ約75%割引維持）',
    directVerdictZh: 'Google Cloud 计划于 2027 年 1 月 28 日关停 gemini-3.6-flash 与 gemini-3.7-flash。请尽快将 Vertex AI 与生产流水线中的硬编码模型 ID 切至 gemini-3.8-flash，并在切换后复核工具调用与安全阈值设置。',
    directVerdictEn: 'Google Cloud shuts down gemini-3.6-flash and gemini-3.7-flash on January 28, 2027. Update hardcoded Vertex AI and SDK model identifiers to gemini-3.8-flash and validate structured tool responses and safety filters.',
    breakingChangesZh: [
      'Vertex AI 与 Gemini Developer API（AI Studio）的停服节奏与自动路由行为可能不同，企业生产环境切勿依赖隐式自动重定向',
      '若使用 Context Caching，需在新模型 ID 下重新创建缓存句柄（旧模型下的缓存对象不可跨版本复用）',
      '检查区域部署可用性（us-central1 / global endpoint）与配额配比（RPM/RPD 太平洋午夜清零规则）',
    ],
    breakingChangesEn: [
      'Vertex AI and Gemini Developer API (AI Studio) follow separate deprecation and rerouting policies—never rely on implicit redirects in production',
      'Explicit Context Caching handles are bound to the model ID and must be recreated on gemini-3.8-flash',
      'Verify regional endpoint availability and daily RPD quota allocations (resetting at Midnight Pacific Time)',
    ],
    breakingChangesJa: [
      'Vertex AI と AI Studio（Developer API）では終了・リルート挙動が異なるため明示的移行が必要です',
      'Context Caching のキャッシュハンドルはモデル ID 紐づきのため再作成が必要です',
      'リージョン対応状況と RPD クォータ（太平洋時間0時＝日本時間17時リセット）を確認してください',
    ],
    beforeCode: `// Legacy Vertex AI / Gemini SDK call (shuts down 2027-01-28)
const response = await ai.models.generateContent({
  model: "gemini-3.7-flash", // or "gemini-3.6-flash"
  contents: prompt,
});`,
    afterCode: `// Target GA Flash successor
const response = await ai.models.generateContent({
  model: "gemini-3.8-flash",
  contents: prompt,
});`,
    codeLang: 'ts',
    officialDocLabel: 'Google Gemini Deprecations',
    officialDocUrl: 'https://ai.google.dev/gemini-api/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: 'Google AI Studio 和 Vertex AI 的 Gemini 停服日期为什么经常不一致？',
        a: 'AI Studio（Developer API）面向快速迭代，部分旧版本会提前废弃或自动重路由；Vertex AI 面向企业 SLA，有独立的 Google Cloud 生命周期公告和固定停服日期。',
      },
      {
        q: '切到 gemini-3.8-flash 后，旧的 Context Cache 还能用吗？',
        a: '不能。Gemini 显式缓存资源绑定特定模型版本号，切模型后需要重新写入并更新 cache name。',
      },
    ],
    faqEn: [
      {
        q: 'Why do Google AI Studio and Vertex AI have different Gemini shutdown dates?',
        a: 'AI Studio (Gemini Developer API) iterates faster and sometimes auto-reroutes traffic, whereas Google Cloud Vertex AI publishes independent enterprise shutdown dates.',
      },
      {
        q: 'Can existing Context Caching handles be reused across gemini-3.7-flash and gemini-3.8-flash?',
        a: 'No. Cached content objects are pinned to the exact model version and must be recreated under the target model ID.',
      },
    ],
  },
  {
    slug: 'gemini-preview-tts-models',
    provider: 'google',
    providerLabel: 'Google Gemini',
    platformZh: 'Gemini API（预览语音合成模型）',
    platformEn: 'Gemini API (Preview TTS models)',
    platformJa: 'Gemini API（プレビュー TTS モデル）',
    nameZh: 'Gemini 2.5 / 3.1 Preview TTS 语音模型最早退场窗口与迁移清单',
    nameEn: 'Gemini 2.5 & 3.1 Preview TTS Models Retirement Window Guide',
    nameJa: 'Gemini 2.5 / 3.1 Preview TTS モデル終了予定＆移行ガイド',
    legacyIds: ['gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-tts-preview'],
    status: 'upcoming',
    deprecatedDate: '2026-12-01',
    shutdownDate: '2027-01-30',
    shutdownTimezoneNoteZh: '2027-01-30 起（Preview 模型最早退场窗口）',
    shutdownTimezoneNoteEn: '2027-01-30 or later (earliest preview retirement window)',
    shutdownTimezoneNoteJa: '2027-01-30 以降（プレビュー終了最短予定）',
    replacementId: 'gemini-3.8-flash-tts',
    replacementAltIds: ['google-cloud-chirp-3-hd'],
    legacyPricing: { input: 0.5, cacheRead: 0.125, output: 10 },
    replacementPricing: { input: 0.5, cacheRead: 0.125, output: 10 },
    pricingBasisNoteZh: '音频输出 Token 单价高于文本输出；Preview 模型随时可能无长时间宽限下线，生产业务应尽早迁移至 GA 语音端点。',
    pricingBasisNoteEn: 'Audio output tokens bill at higher per-1M rates than text; preview endpoints carry shorter deprecation notice and should move to GA TTS.',
    costDeltaZh: '消除 Preview 突发下线风险，切换至正式 GA 语音端点',
    costDeltaEn: 'Eliminates preview shutdown risk by moving onto GA audio endpoints',
    costDeltaJa: 'プレビュー突然終了リスクを回避し GA 音声モデルへ移行',
    directVerdictZh: 'gemini-2.5-flash-preview-tts 与 gemini-3.1-flash-tts-preview 最早将于 2027 年 1 月 30 日进入退场窗口。Preview 语音模型不提供长期企业 SLA，线上语音播报与播客合成业务应尽快迁移到 GA 版本或 Cloud TTS。',
    directVerdictEn: 'Preview TTS endpoints gemini-2.5-flash-preview-tts and gemini-3.1-flash-tts-preview reach their earliest retirement window on January 30, 2027. Move production voice pipelines to GA TTS models to avoid sudden preview cutoffs.',
    breakingChangesZh: [
      'Preview 后缀模型官方只保证最短两周至数周的预告期，不适合长期留在生产配置里',
      'GA 版本的音频采样率、默认 speaker 音色名称与多说话人配置字段需重新校验',
    ],
    breakingChangesEn: [
      'Preview-suffixed Gemini models carry short notice windows and are not covered by long-term production SLAs',
      'Verify audio sample rate, speaker voice labels, and multi-speaker config parameters on the GA endpoint',
    ],
    breakingChangesJa: [
      'preview 付きモデルは告知期間が短く本番 SLA 対象外です',
      'GA 版移行時はサンプルレートや話者名パラメータを再確認してください',
    ],
    beforeCode: `// Preview TTS endpoint (earliest retirement window 2027-01-30)
const audio = await ai.models.generateContent({
  model: "gemini-2.5-flash-preview-tts",
  contents: "Welcome to T Salon.",
});`,
    afterCode: `// Migrate to GA TTS model (verify active GA ID in Gemini docs)
const audio = await ai.models.generateContent({
  model: "gemini-3.8-flash-tts",
  contents: "Welcome to T Salon.",
});`,
    codeLang: 'ts',
    officialDocLabel: 'Google Gemini Deprecations',
    officialDocUrl: 'https://ai.google.dev/gemini-api/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '为什么不能在正式产品里长期使用带 -preview 后缀的模型？',
        a: '各家厂商对 Preview 模型都不承诺 60 天以上退场缓冲期，且限流配额（RPD/RPM）明显更低，一旦进入退场窗口容易导致线上大面积 404。',
      },
    ],
    faqEn: [
      {
        q: 'Why should production apps avoid pinning -preview Gemini model IDs?',
        a: 'Preview models carry significantly shorter retirement notice windows and stricter rate limits than GA releases.',
      },
    ],
  },
  {
    slug: 'dashscope-deepseek-r1-distill-and-third-party',
    provider: 'alibaba',
    providerLabel: 'Alibaba Cloud',
    platformZh: '阿里云百炼 / DashScope（第三方及蒸馏模型批次）',
    platformEn: 'Alibaba Cloud DashScope (DeepSeek Distill & 3P batch)',
    platformJa: 'Alibaba Cloud DashScope（DeepSeek 蒸留・サードパーティ群）',
    nameZh: '阿里云百炼 DeepSeek-R1 蒸馏版、Kimi-K2.5、GLM-5 等下线迁移指南',
    nameEn: 'DashScope DeepSeek-R1 Distill, Kimi-K2.5 & GLM-5 Retirement Guide',
    nameJa: 'DashScope DeepSeek-R1 蒸留・Kimi-K2.5・GLM-5 終了移行ガイド',
    legacyIds: [
      'deepseek-r1-distill-llama-70b',
      'deepseek-r1-distill-llama-8b',
      'deepseek-r1-distill-qwen-1.5b',
      'kimi-k2.5',
      'glm-5',
      'baichuan2-turbo',
      'cosyvoice-v3-plus',
    ],
    status: 'upcoming',
    deprecatedDate: '2026-12-30',
    shutdownDate: '2027-03-01',
    shutdownTimezoneNoteZh: '2027-03-01 10:00（北京时间 UTC+8，2026-12-30 已停新购）',
    shutdownTimezoneNoteEn: '2027-03-01 10:00 UTC+8 (new activations closed 2026-12-30)',
    shutdownTimezoneNoteJa: '2027-03-01 11:00 JST（10:00 UTC+8・新規購入停止済）',
    replacementId: 'deepseek-reasoner',
    replacementAltIds: ['qwen4-35b-a3b', 'qwen3.8-flash', 'deepseek-chat'],
    legacyPricing: { input: 0.28, cacheRead: 0.07, output: 0.85 },
    replacementPricing: { input: 0.28, cacheRead: 0.028, output: 0.42 },
    pricingBasisNoteZh: '迁回 DeepSeek 官方直连 API（含自动磁盘前缀缓存与夜间错峰折扣）或切 Qwen4 主线模型，推理性价比更优。',
    pricingBasisNoteEn: 'Moving to native DeepSeek API (with automatic disk prefix caching and off-peak discounts) or Qwen4 reduces cost per reasoned output.',
    costDeltaZh: '切 DeepSeek 原生 API 享自动缓存与错峰折扣，或转 Qwen4 主线',
    costDeltaEn: 'Native DeepSeek API adds disk cache + off-peak pricing; or move to Qwen4',
    costDeltaJa: 'DeepSeek 公式 API（自動キャッシュ＋オフピーク割引）または Qwen4 へ移行',
    directVerdictZh: '阿里云百炼已于 2026 年 12 月 30 日停止新购，并将于 2027 年 3 月 1 日 10:00 统一清退 DeepSeek-R1 蒸馏系列、kimi-k2.5、glm-5、baichuan2-turbo 与 cosyvoice-v3-plus。建议在 2 月中旬前切回原生官方 API 或升级到 Qwen4 主力模型。',
    directVerdictEn: 'Alibaba Cloud DashScope closed new activations on December 30, 2026 and retires DeepSeek-R1 distilled variants, kimi-k2.5, glm-5, baichuan2-turbo, and cosyvoice-v3-plus on March 1, 2027 (10:00 UTC+8). Migrate to native provider APIs or Qwen4 before QPM throttling starts.',
    breakingChangesZh: [
      '2026-12-30 起已无法新开通或续购对应资源包，2027-03-01 后调用将直接返回失败且文档下架',
      '从百炼托管切到 DeepSeek 原生 API 时需更换 base_url 与 API Key，并注意 reasoning_content 字段解析差异',
      '若业务强依赖本地私有化小参数推理模型（原 8B/70B 蒸馏），可评估 Qwen4-35B-A3B（仅 3B 激活）自托管替代',
    ],
    breakingChangesEn: [
      'New commercial activations ended December 30, 2026; calls fail outright after March 1, 2027 10:00 UTC+8',
      'Switching from DashScope to native DeepSeek API requires updating base_url, API key, and reasoning_content field handling',
      'Teams needing self-hosted open-weights alternatives for 8B/70B distillations can evaluate Qwen4-35B-A3B (3B active MoE)',
    ],
    breakingChangesJa: [
      '2026年12月30日で新規受付終了、2027年3月1日11:00 JSTに完全停止されます',
      'DeepSeek 公式 API へ切り替える際は base_url と reasoning_content の応答形式を確認してください',
      'ローカル運用代替には 3B アクティブ MoE の Qwen4-35B-A3B 等が候補になります',
    ],
    beforeCode: `# Legacy DashScope hosted DeepSeek-R1 Distill (retires 2027-03-01)
client = OpenAI(base_url="https://dashscope.aliyuncs.com/compatible-mode/v1", api_key=DASHSCOPE_KEY)
res = client.chat.completions.create(model="deepseek-r1-distill-llama-70b", messages=msgs)`,
    afterCode: `# Option A: Native DeepSeek API (auto disk cache + off-peak pricing)
client = OpenAI(base_url="https://api.deepseek.com", api_key=DEEPSEEK_KEY)
res = client.chat.completions.create(model="deepseek-reasoner", messages=msgs)`,
    codeLang: 'python',
    officialDocLabel: 'Alibaba Cloud Model Studio Docs',
    officialDocUrl: 'https://www.alibabacloud.com/help/en/model-studio/',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '百炼下线 deepseek-r1-distill-llama-70b 是 DeepSeek 官方停服了吗？',
        a: '不是。这是阿里云百炼平台对老批次托管镜像的清退，DeepSeek 官方 API（api.deepseek.com）及开源权重本身不受影响。',
      },
    ],
    faqEn: [
      {
        q: 'Does DashScope retiring deepseek-r1-distill-llama-70b mean DeepSeek itself shut down?',
        a: 'No. This retirement applies specifically to Alibaba Cloud Model Studio hosted legacy snapshots; DeepSeek native API and open weights remain unaffected.',
      },
    ],
  },
  {
    slug: 'claude-sonnet-4-5-bedrock',
    provider: 'anthropic',
    providerLabel: 'Anthropic',
    platformZh: 'Anthropic API（已退场）/ AWS Bedrock 延期窗口',
    platformEn: 'Anthropic API (retired) / Amazon Bedrock extended window',
    platformJa: 'Anthropic API（終了済）/ AWS Bedrock 延長期間',
    nameZh: 'Claude Sonnet 4.5 停服状态与 AWS Bedrock 宽限期迁移指南',
    nameEn: 'Claude Sonnet 4.5 Retirement Status & AWS Bedrock Window Guide',
    nameJa: 'Claude Sonnet 4.5 終了状況＆AWS Bedrock 延長期限ガイド',
    legacyIds: ['claude-sonnet-4-5', 'anthropic.claude-sonnet-4-5-v1:0'],
    status: 'upcoming',
    deprecatedDate: '2026-09-30',
    shutdownDate: '2027-04-15',
    shutdownTimezoneNoteZh: 'Anthropic 原生已于 2026-11-30 停服；AWS Bedrock 合作窗口延续至约 2027 年 4 月中旬',
    shutdownTimezoneNoteEn: 'Retired 2026-11-30 on Anthropic API; AWS Bedrock window runs through mid-April 2027',
    shutdownTimezoneNoteJa: 'Anthropic API は 2026-11-30 終了済・AWS Bedrock は 2027年4月中旬まで',
    replacementId: 'claude-sonnet-5-6',
    replacementAltIds: ['claude-sonnet-5-5', 'claude-opus-5-6'],
    legacyPricing: { input: 3.0, cacheRead: 0.3, output: 15.0 },
    replacementPricing: { input: 3.0, cacheRead: 0.3, output: 15.0 },
    pricingBasisNoteZh: 'Sonnet 档位标准参考价维持 $3/$15（90% 缓存读 $0.30），平滑升级几乎无额外单价负担。',
    pricingBasisNoteEn: 'Sonnet tier holds $3/$15 reference pricing ($0.30 cached read), making migration price-neutral on equivalent token usage.',
    costDeltaZh: '同档位平价升级（$3/$15），原生 API 已停、Bedrock 须 4 月前切完',
    costDeltaEn: 'Price-neutral upgrade ($3/$15); Anthropic API retired, Bedrock cutoff mid-April 2027',
    costDeltaJa: '同価格帯（$3/$15）で移行可能・Bedrock 利用者は4月中旬までに切替必須',
    directVerdictZh: 'Claude Sonnet 4.5 已于 2026 年 11 月 30 日在 Anthropic 原生 API 正式退场；目前仅 Amazon Bedrock 等合作云平台保留宽限窗口至 2027 年 4 月中旬。所有仍在 Bedrock 上调用 Sonnet 4.5 的企业团队务必在 Q1 内完成向 Sonnet 5.6 的切换。',
    directVerdictEn: 'Claude Sonnet 4.5 retired on Anthropic native API on November 30, 2026, while partner clouds like Amazon Bedrock maintain extended availability through mid-April 2027. Move Bedrock production traffic to Claude Sonnet 5.6 in Q1 2027.',
    breakingChangesZh: [
      '若业务同时走原生 API 与 Bedrock 容灾，原生链路现已无法调用 claude-sonnet-4-5，双活配置需立即统一到 5.x',
      'Bedrock 跨区域推理（Cross-region inference profile）需同步核对目标 Sonnet 5.6 Profile ID 与 IAM Policy 放行范围',
    ],
    breakingChangesEn: [
      'Multi-cloud failovers spanning Anthropic direct API and Bedrock are already broken on 4.5—align both paths on Claude 5.5/5.6',
      'Update AWS IAM model ARN allowlists and Bedrock cross-region inference profile IDs before shifting traffic',
    ],
    breakingChangesJa: [
      'Anthropic 公式 API と Bedrock のマルチクラウド構成では既に公式側が停止しています',
      'Bedrock の IAM ポリシー ARN とクロスリージョン推論プロファイル ID を更新してください',
    ],
    beforeCode: `// AWS Bedrock legacy Sonnet 4.5 (window closes ~mid-April 2027)
const modelId = "us.anthropic.claude-sonnet-4-5-v1:0";`,
    afterCode: `// Target Bedrock & Anthropic aligned Sonnet 5.6
const modelId = "us.anthropic.claude-sonnet-5-6-v1:0";`,
    codeLang: 'ts',
    officialDocLabel: 'Anthropic Model Deprecations',
    officialDocUrl: 'https://platform.claude.ai/docs/en/about-claude/model-deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '为什么我的代码在 AWS Bedrock 还能调 Claude Sonnet 4.5，换直连 Anthropic 就报错？',
        a: '因为 Anthropic 原生平台已在 2026 年 11 月 30 日下线了 Sonnet 4.5，而 Bedrock 拥有独立的合作云退场排期（延续至 2027 年 4 月中旬）。',
      },
    ],
    faqEn: [
      {
        q: 'Why does Claude Sonnet 4.5 still respond on Amazon Bedrock while failing on Anthropic API?',
        a: 'Anthropic retired Sonnet 4.5 on Anthropic-operated platforms on November 30, 2026, while Amazon Bedrock maintains a separate partner sunset window into mid-April 2027.',
      },
    ],
  },
  {
    slug: 'openai-gpt-4-turbo-and-gpt-3-5-turbo',
    provider: 'openai',
    providerLabel: 'OpenAI',
    platformZh: 'OpenAI API（已停服）',
    platformEn: 'OpenAI API (Retired)',
    platformJa: 'OpenAI API（提供終了済）',
    nameZh: 'OpenAI GPT-3.5 Turbo / GPT-4-0613 / GPT-4 Turbo 停服替代方案',
    nameEn: 'OpenAI GPT-3.5-Turbo, GPT-4-0613 & GPT-4-Turbo Retired Migration',
    nameJa: 'OpenAI GPT-3.5 Turbo / GPT-4 Turbo（終了済）代替移行先',
    legacyIds: ['gpt-3.5-turbo-legacy', 'gpt-4-0613', 'gpt-4-1106-preview', 'gpt-4-turbo-2024-04-09'],
    status: 'retired',
    deprecatedDate: '2026-07-01',
    shutdownDate: '2026-10-23',
    shutdownTimezoneNoteZh: '已于 2026-10-23 正式停服',
    shutdownTimezoneNoteEn: 'Retired on 2026-10-23',
    shutdownTimezoneNoteJa: '2026-10-23 提供終了済',
    replacementId: 'gpt-5.4-mini',
    replacementAltIds: ['gpt-5.6-luna', 'gpt-5.6-terra'],
    legacyPricing: { input: 10.0, cacheRead: 10.0, output: 30.0 },
    replacementPricing: { input: 0.4, cacheRead: 0.04, output: 1.6 },
    pricingBasisNoteZh: '对比旧版 GPT-4 Turbo（$10/$30 无缓存折扣）与 GPT-5.4 Mini（$0.40/$1.60），降本幅度超过 90%。',
    pricingBasisNoteEn: 'Replacing legacy GPT-4 Turbo ($10/$30, no caching) with GPT-5.4 Mini ($0.40/$1.60) cuts token spend by >90%.',
    costDeltaZh: '相比 GPT-4 Turbo 降本 90%+，且质量与上下文大幅提升',
    costDeltaEn: '>90% cheaper than legacy GPT-4 Turbo with larger context & caching',
    costDeltaJa: '旧 GPT-4 Turbo 比で90%以上のコスト削減',
    directVerdictZh: 'OpenAI 已于 2026 年 10 月 23 日成批关停早期的 gpt-3.5-turbo、gpt-4-0613 与 gpt-4-turbo-2024-04-09 快照。遇到 404 model_not_found 报错的老项目直接切换到 gpt-5.4-mini 或 gpt-5.6-luna 即可恢复并大幅省钱。',
    directVerdictEn: 'OpenAI shut down legacy gpt-3.5-turbo, gpt-4-0613, and gpt-4-turbo-2024-04-09 snapshots on October 23, 2026. If legacy services now throw 404 model_not_found errors, switch directly to gpt-5.4-mini or gpt-5.6-luna.',
    breakingChangesZh: [
      '旧版 functions / function_call 字段已废弃，需统一升级为 tools / tool_choice 参数格式',
      'Prompt Objects API 已于 2026 年 11 月 30 日同步关停，旧模板需迁回代码侧版本管理',
    ],
    breakingChangesEn: [
      'Legacy functions / function_call parameters should be upgraded to the modern tools / tool_choice schema',
      'Prompt Objects in the OpenAI API also shut down on November 30, 2026—manage prompts in code or versioned templates',
    ],
    breakingChangesJa: [
      '旧 functions / function_call 記法は tools / tool_choice 形式へ更新してください',
      'OpenAI Prompt Objects も2026年11月30日に終了しています',
    ],
    beforeCode: `# Retired 2026-10-23 -> returns 404 model_not_found
client.chat.completions.create(model="gpt-4-turbo-2024-04-09", messages=msgs)`,
    afterCode: `# Drop-in low-cost replacement
client.chat.completions.create(model="gpt-5.4-mini", messages=msgs)`,
    codeLang: 'python',
    officialDocLabel: 'OpenAI Deprecations',
    officialDocUrl: 'https://platform.openai.com/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '老项目报 The model gpt-4-0613 does not exist 怎么最快修复？',
        a: '该批老快照已在 2026-10-23 永久关停，把配置文件里的模型 ID 替换为 gpt-5.4-mini（高性价比）或 gpt-5.6-terra（高精度）并回归测试工具调用即可。',
      },
    ],
    faqEn: [
      {
        q: 'How do I fix "The model gpt-4-0613 does not exist" in an older app?',
        a: 'Those snapshots permanently shut down on October 23, 2026. Update the model ID to gpt-5.4-mini (lowest cost) or gpt-5.6-terra and update any legacy function_call fields to tools.',
      },
    ],
  },
  {
    slug: 'claude-4-0-sonnet-and-opus',
    provider: 'anthropic',
    providerLabel: 'Anthropic',
    platformZh: 'Claude API（已停服）',
    platformEn: 'Claude API (Retired)',
    platformJa: 'Claude API（提供終了済）',
    nameZh: 'Claude 4.0（Sonnet 4 / Opus 4）与 Claude 3.x 已退场迁移指南',
    nameEn: 'Claude Sonnet 4, Opus 4 & Claude 3.x Retired Migration Guide',
    nameJa: 'Claude Sonnet 4 / Opus 4（終了済）移行ガイド',
    legacyIds: ['claude-sonnet-4-20250514', 'claude-opus-4-20250514', 'claude-3-7-sonnet', 'claude-3-5-haiku', 'claude-3-opus'],
    status: 'retired',
    deprecatedDate: '2026-04-15',
    shutdownDate: '2026-06-15',
    shutdownTimezoneNoteZh: 'Claude 3 Opus 于 2026-01-05 退场；Claude 4.0 系列于 2026-06-15 退场',
    shutdownTimezoneNoteEn: 'Claude 3 Opus retired 2026-01-05; Claude 4.0 retired 2026-06-15',
    shutdownTimezoneNoteJa: 'Claude 3 Opus は 2026-01-05、Claude 4.0 は 2026-06-15 に終了済',
    replacementId: 'claude-sonnet-5-6',
    replacementAltIds: ['claude-opus-5-6', 'claude-haiku-5-5'],
    legacyPricing: { input: 3.0, cacheRead: 0.3, output: 15.0 },
    replacementPricing: { input: 3.0, cacheRead: 0.3, output: 15.0 },
    pricingBasisNoteZh: '从 Claude 4.0 切至 Claude 5.6 同档位单价持平（Opus 线大幅降价），生命周期更长。',
    pricingBasisNoteEn: 'Sonnet 4 to 5.6 is price-neutral ($3/$15), while Opus 4 to 5.6 lowers per-token rates substantially.',
    costDeltaZh: 'Sonnet 线平价升级；Opus 线直降超 60%',
    costDeltaEn: 'Sonnet price-neutral; Opus tier drops >60% per token',
    costDeltaJa: 'Sonnet は同価格、Opus は60%以上コスト削減',
    directVerdictZh: 'Claude 3 系列与 Claude 4.0（Sonnet 4 / Opus 4）均已从直连 API 退场，继续请求会直接报错。请将老项目中的模型字符串统一升级至 Claude 5.5/5.6 系列。',
    directVerdictEn: 'Claude 3.x and Claude 4.0 (Sonnet 4 / Opus 4) are retired from Anthropic direct API availability. Update all legacy model strings to Claude 5.5/5.6 equivalents immediately.',
    breakingChangesZh: [
      '部分早年 Claude 3.x 使用的旧 anthropic-version 或非标准 max_tokens 上限需按新版 SDK 默认值刷新',
      '若业务只需高频低延迟分类/抽取（原 Claude 3.5 Haiku），优先切往 claude-haiku-5-5 控制延迟与费用',
    ],
    breakingChangesEn: [
      'Refresh outdated anthropic-version headers and max_tokens caps left over from Claude 3.x integrations',
      'High-throughput classification workloads formerly on Claude 3.5 Haiku should target claude-haiku-5-5',
    ],
    breakingChangesJa: [
      'Claude 3.x 時代の古い anthropic-version ヘッダーや max_tokens 設定を見直してください',
      '旧 Haiku の軽量処理は claude-haiku-5-5 への移行が最適です',
    ],
    beforeCode: `// Retired 2026-06-15 -> API error
const msg = await anthropic.messages.create({ model: "claude-sonnet-4-20250514", max_tokens: 4096, messages });`,
    afterCode: `// Active Claude 5.6 generation
const msg = await anthropic.messages.create({ model: "claude-sonnet-5-6", max_tokens: 4096, messages });`,
    codeLang: 'ts',
    officialDocLabel: 'Anthropic Model Deprecations',
    officialDocUrl: 'https://platform.claude.ai/docs/en/about-claude/model-deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: 'Claude 3 Opus 现在完全用不了了吗？',
        a: 'Claude 3 Opus 已于 2026 年 1 月 5 日从常规 API 退场（仅保留在 Anthropic 模型归档与特殊申请/claude.ai 研究访问中），生产代码应全部迁往 Claude 5.x。',
      },
    ],
    faqEn: [
      {
        q: 'Is Claude 3 Opus still callable via standard API keys?',
        a: 'No. Claude 3 Opus retired from general API availability on January 5, 2026, and production workloads should run on Claude 5.5/5.6.',
      },
    ],
  },
  {
    slug: 'gemini-2-5-pro-and-flash',
    provider: 'google',
    providerLabel: 'Google Gemini',
    platformZh: 'Vertex AI（2026-10-20 停服）/ AI Studio（2026-11 废弃重路由）',
    platformEn: 'Vertex AI (shut down 2026-10-20) / AI Studio (deprecated Nov 2026)',
    platformJa: 'Vertex AI（2026-10-20 終了）/ AI Studio（2026-11 廃止）',
    nameZh: 'Google Gemini 2.5 Pro / Flash / Flash-Lite 退场替代迁移指南',
    nameEn: 'Google Gemini 2.5 Pro, Flash & Flash-Lite Retired Migration Guide',
    nameJa: 'Google Gemini 2.5 Pro / Flash（終了済）移行ガイド',
    legacyIds: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
    status: 'retired',
    deprecatedDate: '2026-08-20',
    shutdownDate: '2026-10-20',
    shutdownTimezoneNoteZh: 'Vertex AI 已于 2026-10-20 停服；AI Studio 于 2026 年 11–12 月逐步重路由至 3.x',
    shutdownTimezoneNoteEn: 'Shut down 2026-10-20 on Vertex AI; AI Studio deprecated/rerouted Nov–Dec 2026',
    shutdownTimezoneNoteJa: 'Vertex AI は 2026-10-20 終了済・AI Studio は 3.x 系へ順次リルート',
    replacementId: 'gemini-3.8-flash',
    replacementAltIds: ['gemini-3.8-pro'],
    legacyPricing: { input: 1.25, cacheRead: 0.31, output: 10.0 },
    replacementPricing: { input: 0.3, cacheRead: 0.075, output: 1.2 },
    pricingBasisNoteZh: '原 Gemini 2.5 Pro 常规任务迁移至新一代 3.8 Flash 可显著降本，复杂长文档推理则对标 Gemini 3 Pro 系列。',
    pricingBasisNoteEn: 'Routine Gemini 2.5 Pro tasks migrating to Gemini 3.8 Flash cut token spend dramatically; keep deep reasoning on Gemini 3 Pro.',
    costDeltaZh: '常规任务转 3.8 Flash 降本约 75%，消除自动重路由的不确定性',
    costDeltaEn: 'Up to ~75% cheaper on 3.8 Flash and removes unpredictable auto-rerouting',
    costDeltaJa: '3.8 Flash 移行で最大約75%削減＋予期せぬ自動リルートを解消',
    directVerdictZh: 'Gemini 2.5 Pro / Flash / Flash-Lite 已于 2026 年 10 月 20 日在 Vertex AI 关停，并在 AI Studio 进入废弃与自动重路由阶段。与其依赖官方隐式重路由导致线上输出风格漂移，不如显式锁定到 gemini-3.8-flash 或 3.x Pro。',
    directVerdictEn: 'Gemini 2.5 Pro, Flash, and Flash-Lite shut down on Google Cloud Vertex AI on October 20, 2026, with AI Studio deprecating and auto-rerouting traffic in late 2026. Pin explicitly to gemini-3.8-flash or Gemini 3 Pro to prevent silent output drift.',
    breakingChangesZh: [
      'Google AI Studio 自动重路由会改变系统提示词遵循度与输出长度分布，必须显式切换模型 ID 并跑回归评估',
      '同步升级至新版 @google/genai SDK（弃用旧版 @google/generative-ai）以避免字段不兼容',
    ],
    breakingChangesEn: [
      'Implicit AI Studio rerouting changes output formatting and verbosity—pin an explicit target model ID and run regression evals',
      'Upgrade from the legacy @google/generative-ai SDK to the unified @google/genai SDK if not yet migrated',
    ],
    breakingChangesJa: [
      'AI Studio の自動リルート任せだと出力形式が変動するため、明示的に新モデル ID を固定してください',
      '旧 SDK（@google/generative-ai）利用時は統一 SDK（@google/genai）への更新も推奨されます',
    ],
    beforeCode: `# Legacy Vertex AI / AI Studio Gemini 2.5 (retired Oct–Nov 2026)
resp = client.models.generate_content(model="gemini-2.5-flash", contents=prompt)`,
    afterCode: `# Explicit Gemini 3.8 Flash target (no silent reroute drift)
resp = client.models.generate_content(model="gemini-3.8-flash", contents=prompt)`,
    codeLang: 'python',
    officialDocLabel: 'Google Gemini Deprecations',
    officialDocUrl: 'https://ai.google.dev/gemini-api/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '为什么 AI Studio 上填 gemini-2.5-flash 还能偶尔返回结果，但 Vertex AI 直接 404？',
        a: 'Vertex AI 已在 2026-10-20 彻底关停 2.5 端点；而 AI Studio 对部分废弃 ID 采取了过渡期自动重路由到 3.x Flash 的策略，但这种过渡路由随时可能彻底停止且会造成输出行为偏移。',
      },
    ],
    faqEn: [
      {
        q: 'Why does gemini-2.5-flash fail on Vertex AI while still returning responses on AI Studio?',
        a: 'Vertex AI hard-shut down 2.5 endpoints on October 20, 2026, whereas AI Studio transitioned deprecated traffic via temporary auto-rerouting to newer 3.x Flash models.',
      },
    ],
  },
  {
    slug: 'gemini-2-0-flash',
    provider: 'google',
    providerLabel: 'Google Gemini',
    platformZh: 'Google Gemini API / Vertex AI（已停服）',
    platformEn: 'Google Gemini API & Vertex AI (Retired)',
    platformJa: 'Google Gemini API / Vertex AI（提供終了済）',
    nameZh: 'Google Gemini 2.0 Flash / Flash-Lite（已停服）快速迁移指南',
    nameEn: 'Google Gemini 2.0 Flash & Flash-Lite Retired Migration Guide',
    nameJa: 'Google Gemini 2.0 Flash / Flash-Lite（終了済）移行ガイド',
    legacyIds: ['gemini-2.0-flash', 'gemini-2.0-flash-lite'],
    status: 'retired',
    deprecatedDate: '2026-03-01',
    shutdownDate: '2026-06-01',
    shutdownTimezoneNoteZh: '已于 2026-06-01 全面关停',
    shutdownTimezoneNoteEn: 'Fully shut down on 2026-06-01',
    shutdownTimezoneNoteJa: '2026-06-01 完全終了済',
    replacementId: 'gemini-3.8-flash',
    replacementAltIds: ['gemini-3.8-flash-lite'],
    legacyPricing: { input: 0.1, cacheRead: 0.025, output: 0.4 },
    replacementPricing: { input: 0.3, cacheRead: 0.075, output: 1.2 },
    pricingBasisNoteZh: '旧 2.0 Flash 端点已彻底关闭；对单价极度敏感的轻量流水线可选最新 Flash-Lite 档位。',
    pricingBasisNoteEn: 'Gemini 2.0 endpoints are permanently turned off; cost-sensitive high-volume pipelines should use the current Flash-Lite tier.',
    costDeltaZh: '端点已彻底下线；轻量批量任务优先选 Flash-Lite 档位控费',
    costDeltaEn: 'Endpoint permanently off; use current Flash-Lite for ultra-low-cost batch jobs',
    costDeltaJa: '完全終了済・低単価バッチ処理は現行 Flash-Lite 系を選択',
    directVerdictZh: 'gemini-2.0-flash 与 gemini-2.0-flash-lite 已于 2026 年 6 月 1 日全面关停且不可访问。直接将老代码替换为 gemini-3.8-flash（或现行 Flash-Lite）即可恢复服务。',
    directVerdictEn: 'gemini-2.0-flash and gemini-2.0-flash-lite permanently shut down on June 1, 2026. Replace those identifiers with gemini-3.8-flash or the active Flash-Lite tier to restore failing pipelines.',
    breakingChangesZh: [
      '同时检查免费档 RPD 配额变化，注意每日配额按美国太平洋时间午夜 00:00（北京时间 15:00/16:00）刷新',
      '同步排查旧版 v1beta REST URL 中写死的 gemini-2.0-flash 路径',
    ],
    breakingChangesEn: [
      'Review current free-tier RPD quotas (resetting at Midnight Pacific Time) when switching older prototypes',
      'Search REST configs for hardcoded /v1beta/models/gemini-2.0-flash URLs',
    ],
    breakingChangesJa: [
      '無料枠 RPD リセット時刻（毎日 17:00 JST・夏時間 16:00 JST）と上限変更を確認してください',
      'REST URL に直書きされた /models/gemini-2.0-flash を検索して置換してください',
    ],
    beforeCode: `// Permanently shut down 2026-06-01
const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";`,
    afterCode: `// Active replacement endpoint
const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent";`,
    codeLang: 'ts',
    officialDocLabel: 'Google Gemini Deprecations',
    officialDocUrl: 'https://ai.google.dev/gemini-api/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: 'gemini-2.0-flash 还能通过历史快照版本号继续调用吗？',
        a: '不能。2026 年 6 月 1 日后该代际端点已全面关闭，必须切换到 3.x Flash 现行版本。',
      },
    ],
    faqEn: [
      {
        q: 'Are any dated gemini-2.0-flash snapshots still accessible?',
        a: 'No. Gemini 2.0 Flash and Flash-Lite endpoints were turned off on June 1, 2026.',
      },
    ],
  },
  {
    slug: 'openai-legacy-audio-realtime-jan-2027',
    provider: 'openai',
    providerLabel: 'OpenAI',
    platformZh: 'OpenAI API（旧版 Audio / Realtime 快照）',
    platformEn: 'OpenAI API (Legacy Audio & Realtime snapshots)',
    platformJa: 'OpenAI API（旧 Audio / Realtime スナップショット）',
    nameZh: 'OpenAI 旧版 Audio 与 Realtime 语音快照停服迁移指南',
    nameEn: 'OpenAI Legacy Audio & Realtime Snapshots Shutdown Guide',
    nameJa: 'OpenAI 旧 Audio / Realtime モデル終了カウントダウン＆移行先',
    legacyIds: ['gpt-4o-realtime-preview', 'gpt-4o-mini-realtime-preview', 'gpt-4o-audio-preview'],
    status: 'upcoming',
    deprecatedDate: '2026-10-20',
    shutdownDate: '2027-01-20',
    shutdownTimezoneNoteZh: '2027-01-20（旧版音频/实时语音预览快照计划停服日）',
    shutdownTimezoneNoteEn: '2027-01-20 (legacy audio & realtime preview shutdown date)',
    shutdownTimezoneNoteJa: '2027-01-20（旧音声・リアルタイムプレビュー提供終了日）',
    replacementId: 'gpt-realtime-2.1-mini',
    replacementAltIds: ['gpt-realtime-2.1'],
    legacyPricing: { input: 40.0, cacheRead: 2.5, output: 80.0, unitLabelZh: '音频 Token 参考估算', unitLabelEn: 'est. audio token rate' },
    replacementPricing: { input: 10.0, cacheRead: 2.5, output: 20.0, unitLabelZh: 'Mini 实时音频参考估算', unitLabelEn: 'est. mini realtime rate' },
    pricingBasisNoteZh: '旧版全尺寸 Realtime 音频输入/输出 Token 单价极高，迁往 gpt-realtime-2.1-mini 可大幅压缩实时语音客服成本。',
    pricingBasisNoteEn: 'Moving from legacy full-size realtime previews to gpt-realtime-2.1-mini dramatically lowers voice-agent per-minute audio token bills.',
    costDeltaZh: 'Realtime 2.1 Mini 音频成本大幅下降，协议切至正式 GA Realtime',
    costDeltaEn: 'Lower audio token cost on Realtime 2.1 Mini + GA WebRTC/WebSocket stability',
    costDeltaJa: 'Realtime 2.1 Mini への移行で音声トークン単価を大幅圧縮',
    directVerdictZh: 'OpenAI 旧版 Audio 与 Realtime 预览快照将于 2027 年 1 月 20 日正式关停。实时语音助手与 WebRTC 客服链路应尽快迁移到 gpt-realtime-2.1 / gpt-realtime-2.1-mini，并核对事件帧协议变化。',
    directVerdictEn: 'OpenAI retires legacy audio and realtime preview snapshots on January 20, 2027. Upgrade voice agents and WebRTC pipelines to gpt-realtime-2.1 or gpt-realtime-2.1-mini and audit session event schemas.',
    breakingChangesZh: [
      'Realtime 正式版与早期 preview 的 session.update、VAD 静音检测及音频事件命名有细节差异，不可只改 URL 参数',
      '建议同时将旧版预置提示词迁移至本地受控模板（Prompt Objects 已于 2026-11-30 停服）',
    ],
    breakingChangesEn: [
      'GA Realtime session.update payloads and turn-detection (VAD) event schemas differ from early 4o-realtime-preview builds',
      'Ensure session instructions are passed inline or via your own config store (API Prompt Objects retired Nov 30, 2026)',
    ],
    breakingChangesJa: [
      'GA 版 Realtime API では session.update や VAD イベント仕様が初期プレビューと一部異なります',
      'セッション指示文はコード側で管理してください（Prompt Objects は終了済）',
    ],
    beforeCode: `// Legacy Realtime preview WebSocket (shuts down 2027-01-20)
const wsUrl = "wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview";`,
    afterCode: `// Target GA Realtime 2.1 Mini endpoint
const wsUrl = "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini";`,
    codeLang: 'ts',
    officialDocLabel: 'OpenAI Deprecations',
    officialDocUrl: 'https://platform.openai.com/docs/deprecations',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    faqZh: [
      {
        q: '实时语音业务从 4o-realtime-preview 切到 gpt-realtime-2.1-mini 需要改 WebRTC 信令吗？',
        a: '基础 WebRTC / WebSocket 连接模式保持一致，但需核对 session.update 的音频编码与工具调用事件字段，建议在预发环境跑通完整打断（barge-in）回归。',
      },
    ],
    faqEn: [
      {
        q: 'Do WebRTC voice apps need signaling changes when migrating off gpt-4o-realtime-preview?',
        a: 'Core WebRTC/WebSocket transport stays consistent, but session.update event payloads and audio codec config fields should be regression-tested including barge-in interrupts.',
      },
    ],
  },
];

export function getDeprecationBySlug(slug: string): ModelDeprecationEntry | undefined {
  return MODEL_DEPRECATIONS.find((item) => item.slug === slug);
}

export function renderDeprecationsIndexMarkdown(locale: 'zh' | 'en'): string {
  const isEn = locale === 'en';
  const lines: string[] = [
    isEn
      ? '# Global AI Model Deprecation Countdown & Migration Radar (2026–2027)'
      : '# 全球大模型 API 停服倒计时与替代迁移总表（2026–2027）',
    '',
    isEn
      ? `> Verified snapshot: ${DEPRECATIONS_VERIFIED_DATE} | Canonical URL: https://www.tsalon.tech/en/models/deprecations/ | JSON API: https://www.tsalon.tech/models/deprecations.json`
      : `> 核验快照：${DEPRECATIONS_VERIFIED_DATE} | 规范地址：https://www.tsalon.tech/models/deprecations/ | JSON 数据源：https://www.tsalon.tech/models/deprecations.json`,
    '',
    isEn
      ? '| Provider | Deprecated Model IDs | Shutdown Date | Status | Recommended Replacement | Cost / Migration Impact | Official Source |'
      : '| 厂商 | 涉及模型 ID | 停服日期 | 状态 | 推荐替代模型 | 成本与迁移要点 | 官方出处 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const item of MODEL_DEPRECATIONS) {
    const ids = item.legacyIds.slice(0, 3).map((id) => `\`${id}\``).join(', ');
    const st = item.status === 'upcoming' ? (isEn ? 'Upcoming' : '即将停服') : (isEn ? 'Retired' : '已停服');
    const impact = isEn ? item.costDeltaEn : item.costDeltaZh;
    lines.push(
      `| ${item.providerLabel} | ${ids} | ${item.shutdownDate} | ${st} | \`${item.replacementId}\` | ${impact} | [${item.officialDocLabel}](${item.officialDocUrl}) |`,
    );
  }

  lines.push(
    '',
    isEn ? '## Per-Model Migration Guides' : '## 单模型详细迁移指南',
    '',
    ...MODEL_DEPRECATIONS.map((item) =>
      isEn
        ? `- [${item.nameEn}](https://www.tsalon.tech/en/models/migrate/${item.slug}/) (Markdown twin: https://www.tsalon.tech/en/models/migrate/${item.slug}.md)`
        : `- [${item.nameZh}](https://www.tsalon.tech/models/migrate/${item.slug}/)（纯文本镜像：https://www.tsalon.tech/models/migrate/${item.slug}.md）`,
    ),
  );
  return `${lines.join('\n')}\n`;
}

export function renderMigrationMarkdown(item: ModelDeprecationEntry, locale: 'zh' | 'en'): string {
  const isEn = locale === 'en';
  const title = isEn ? item.nameEn : item.nameZh;
  const verdict = isEn ? item.directVerdictEn : item.directVerdictZh;
  const breaks = isEn ? item.breakingChangesEn : item.breakingChangesZh;
  const faqs = isEn ? item.faqEn : item.faqZh;
  const lines = [
    `# ${title}`,
    '',
    `> ${isEn ? 'Verified' : '核验日期'}: ${item.verifiedAsOf} | ${isEn ? 'Shutdown Date' : '停服日期'}: ${item.shutdownDate} | ${isEn ? 'Official Docs' : '官方文档'}: ${item.officialDocUrl}`,
    '',
    verdict,
    '',
    isEn ? '## Affected Model IDs' : '## 受影响的模型 ID 与快照',
    '',
    ...item.legacyIds.map((id) => `- \`${id}\``),
    '',
    isEn ? '## Recommended Replacement & Reference Pricing (per 1M tokens)' : '## 推荐替代模型与参考单价（每百万 Token）',
    '',
    isEn
      ? `| Metric | Deprecated (\`${item.legacyIds[0]}\`) | Replacement (\`${item.replacementId}\`) |`
      : `| 维度 | 旧模型（\`${item.legacyIds[0]}\`） | 推荐替代（\`${item.replacementId}\`） |`,
    '| --- | --- | --- |',
    `| ${isEn ? 'Input' : '输入'} | $${item.legacyPricing.input} | $${item.replacementPricing.input} |`,
    `| ${isEn ? 'Cached Input' : '缓存读'} | $${item.legacyPricing.cacheRead} | $${item.replacementPricing.cacheRead} |`,
    `| ${isEn ? 'Output' : '输出'} | $${item.legacyPricing.output} | $${item.replacementPricing.output} |`,
    '',
    isEn ? item.pricingBasisNoteEn : item.pricingBasisNoteZh,
    '',
    isEn ? '## Breaking Changes & Migration Checklist' : '## 破坏性变更与迁移核对清单',
    '',
    ...breaks.map((b) => `- ${b}`),
    '',
    isEn ? '## Before / After Code Diff' : '## 迁移前后代码对照',
    '',
    `\`\`\`${item.codeLang}`,
    item.beforeCode,
    '```',
    '',
    `\`\`\`${item.codeLang}`,
    item.afterCode,
    '```',
    '',
    '## FAQ',
    '',
    ...faqs.flatMap((f) => [`### ${f.q}`, '', f.a, '']),
  ];
  return `${lines.join('\n')}\n`;
}
