export const PRICING_SNAPSHOT_DATE = '2026-12-26';
export const PRICING_SOURCE_URL = 'https://openai.com/api/pricing/';

export const MODEL_PRICING = Object.freeze(Object.assign(Object.create(null), {
  // Verified flagship families (exact snapshot prices preserved)
  'gpt-5.6-sol': { input: 4, cacheRead: 0.4, cacheWrite: 5, output: 20 },
  'gpt-5.6-terra': { input: 2, cacheRead: 0.2, cacheWrite: 2.5, output: 12 },
  'gpt-5.6-luna': { input: 0.2, cacheRead: 0.02, cacheWrite: 0.25, output: 1.2 },
  'claude-fable-5': { input: 10, cacheRead: 1, cacheWrite: 12.5, output: 50 },
  'claude-3-5-sonnet': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  // OpenAI / Codex GPT-6 & GPT-5 families
  'gpt-6.3-astra': { input: 8, cacheRead: 0.4, cacheWrite: 8, output: 40 },
  'gpt-6.2-astra': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'gpt-6.2-sol': { input: 4, cacheRead: 0.4, cacheWrite: 5, output: 20 },
  'gpt-6.1-sol': { input: 4, cacheRead: 0.4, cacheWrite: 5, output: 20 },
  'gpt-6.1-terra': { input: 2, cacheRead: 0.2, cacheWrite: 2.5, output: 12 },
  'gpt-6-astra': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'gpt-6-sol': { input: 4, cacheRead: 0.4, cacheWrite: 5, output: 20 },
  'gpt-6-terra': { input: 2, cacheRead: 0.2, cacheWrite: 2.5, output: 12 },
  'gpt-6-luna': { input: 0.2, cacheRead: 0.02, cacheWrite: 0.25, output: 1.2 },
  'gpt-5.5': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'gpt-5.4': { input: 2.5, cacheRead: 0.25, cacheWrite: 2.5, output: 15 },
  'gpt-5.4-mini': { input: 0.4, cacheRead: 0.04, cacheWrite: 0.4, output: 2 },
  'codex-auto-review': { input: 1.5, cacheRead: 0.15, cacheWrite: 1.5, output: 6 },
  'gpt-5.3-codex': { input: 1.75, cacheRead: 0.175, cacheWrite: 1.75, output: 14 },
  'gpt-5.2-codex': { input: 1.75, cacheRead: 0.175, cacheWrite: 1.75, output: 14 },
  'gpt-5.2': { input: 1.75, cacheRead: 0.175, cacheWrite: 1.75, output: 14 },
  'gpt-5.1-codex': { input: 1.25, cacheRead: 0.125, cacheWrite: 1.25, output: 10 },
  'gpt-5.1': { input: 1.25, cacheRead: 0.125, cacheWrite: 1.25, output: 10 },
  'gpt-5-codex': { input: 1.25, cacheRead: 0.125, cacheWrite: 1.25, output: 10 },
  'gpt-5': { input: 1.25, cacheRead: 0.125, cacheWrite: 1.25, output: 10 },
  'gpt-5-mini': { input: 0.25, cacheRead: 0.025, cacheWrite: 0.25, output: 2 },
  'gpt-5-nano': { input: 0.05, cacheRead: 0.005, cacheWrite: 0.05, output: 0.4 },
  'codex-mini': { input: 1.5, cacheRead: 0.375, cacheWrite: 1.5, output: 6 },
  'gpt-4.1': { input: 2, cacheRead: 0.5, cacheWrite: 2, output: 8 },
  'gpt-4.1-mini': { input: 0.4, cacheRead: 0.1, cacheWrite: 0.4, output: 1.6 },
  'gpt-4o': { input: 2.5, cacheRead: 1.25, cacheWrite: 2.5, output: 10 },
  'o3': { input: 2, cacheRead: 0.5, cacheWrite: 2, output: 8 },
  'o4-mini': { input: 1.1, cacheRead: 0.275, cacheWrite: 1.1, output: 4.4 },
  // Anthropic Claude families
  'claude-opus-5-6': { input: 4, cacheRead: 0.2, cacheWrite: 5, output: 20 },
  'claude-sonnet-5-6': { input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10 },
  'claude-opus-5-5': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'claude-sonnet-5-5': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-opus-5': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'claude-sonnet-5': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-opus-4-8': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'claude-sonnet-4-8': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-opus-4-7': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'claude-sonnet-4-7': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-opus-4-6': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'claude-sonnet-4-6': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-opus-4-5': { input: 5, cacheRead: 0.5, cacheWrite: 6.25, output: 25 },
  'claude-sonnet-4-5': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-haiku-4-5': { input: 1, cacheRead: 0.1, cacheWrite: 1.25, output: 5 },
  'claude-opus-4': { input: 15, cacheRead: 1.5, cacheWrite: 18.75, output: 75 },
  'claude-sonnet-4': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-3-7-sonnet': { input: 3, cacheRead: 0.3, cacheWrite: 3.75, output: 15 },
  'claude-3-5-haiku': { input: 0.8, cacheRead: 0.08, cacheWrite: 1, output: 4 },
  // Google Gemini, DeepSeek & xAI families
  'gemini-helium': { input: 1.5, cacheRead: 0.075, cacheWrite: 1.5, output: 7.5 },
  'gemini-4-neon': { input: 2, cacheRead: 0.2, cacheWrite: 2, output: 12 },
  'gemini-4-carbon': { input: 2.5, cacheRead: 0.25, cacheWrite: 2.5, output: 15 },
  'gemini-4-hydrogen-tiered': { input: 1.25, cacheRead: 0.125, cacheWrite: 1.25, output: 10 },
  'gemini-4-hydrogen': { input: 1.25, cacheRead: 0.125, cacheWrite: 1.25, output: 10 },
  'gemini-3.5-pro': { input: 2, cacheRead: 0.2, cacheWrite: 2, output: 12 },
  'gemini-3.5-flash': { input: 0.5, cacheRead: 0.05, cacheWrite: 0.5, output: 3 },
  'gemini-3-pro': { input: 2, cacheRead: 0.2, cacheWrite: 2, output: 12 },
  'gemini-3-flash': { input: 0.5, cacheRead: 0.05, cacheWrite: 0.5, output: 3 },
  'gemini-2.5-pro': { input: 1.25, cacheRead: 0.3, cacheWrite: 1.25, output: 5 },
  'gemini-2.5-flash': { input: 0.3, cacheRead: 0.075, cacheWrite: 0.3, output: 2.5 },
  'deepseek-v4.1-flash': { input: 0.3, cacheRead: 0.006, cacheWrite: 0.3, output: 1.2 },
  'deepseek-v4.1-flash-offpeak': { input: 0.15, cacheRead: 0.003, cacheWrite: 0.15, output: 0.6 },
  'deepseek-v4-pro': { input: 0.55, cacheRead: 0.14, cacheWrite: 0.55, output: 2.19 },
  'deepseek-v4': { input: 0.27, cacheRead: 0.07, cacheWrite: 0.27, output: 1.1 },
  'deepseek-flash': { input: 0.14, cacheRead: 0.035, cacheWrite: 0.14, output: 0.55 },
  'deepseek-chat': { input: 0.27, cacheRead: 0.07, cacheWrite: 0.27, output: 1.1 },
  'deepseek-reasoner': { input: 0.55, cacheRead: 0.14, cacheWrite: 0.55, output: 2.19 },
  'grok-4': { input: 3, cacheRead: 0.75, cacheWrite: 3, output: 15 },
  'grok-3': { input: 3, cacheRead: 0.75, cacheWrite: 3, output: 15 },
  default: { input: 1, cacheRead: 0.2, cacheWrite: 1, output: 4 },
}));

const EXACT_VERIFIED_MODELS = new Set([
  'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna',
  'claude-fable-5', 'claude-3-5-sonnet',
  'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6.1-terra',
  'gpt-6-astra', 'gpt-6-sol', 'gpt-6-terra', 'gpt-6-luna',
  'gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini', 'codex-auto-review',
  'gpt-5.3-codex', 'gpt-5.2-codex', 'gpt-5.2', 'gpt-5.1-codex', 'gpt-5.1',
  'gpt-5-codex', 'gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'codex-mini',
  'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o3', 'o4-mini',
  'claude-opus-5-6', 'claude-sonnet-5-6',
  'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5', 'claude-sonnet-5',
  'claude-opus-4-8', 'claude-sonnet-4-8', 'claude-opus-4-7', 'claude-sonnet-4-7',
  'claude-opus-4-6', 'claude-sonnet-4-6', 'claude-opus-4-5', 'claude-sonnet-4-5', 'claude-haiku-4-5',
  'claude-opus-4', 'claude-sonnet-4', 'claude-3-7-sonnet', 'claude-3-5-haiku',
  'gemini-helium', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen-tiered', 'gemini-4-hydrogen',
  'gemini-3.5-pro', 'gemini-3.5-flash', 'gemini-3-pro', 'gemini-3-flash', 'gemini-2.5-flash',
  'deepseek-v4.1-flash', 'deepseek-v4.1-flash-offpeak', 'deepseek-v4-pro', 'deepseek-v4', 'deepseek-flash', 'deepseek-chat', 'deepseek-reasoner', 'grok-4', 'grok-3',
]);

// Ordered longest/most-specific prefix first so versioned snapshots (e.g.
// claude-sonnet-4-5-20250929, gpt-5.3-codex-high, o3-2025-04-16) map cleanly
// without ever leaking arbitrary private strings.
/** @type {ReadonlyArray<readonly [string, string, boolean]>} */
const MODEL_PREFIX_RULES = Object.freeze([
  ['gpt-6.3-astra', 'gpt-6.3-astra', false],
  ['gpt-6.2-astra', 'gpt-6.2-astra', false],
  ['gpt-6.2-sol', 'gpt-6.2-sol', false],
  ['gpt-6.1-sol', 'gpt-6.1-sol', false],
  ['gpt-6.1-terra', 'gpt-6.1-terra', false],
  ['gpt-6-astra', 'gpt-6-astra', false],
  ['gpt-6-sol', 'gpt-6-sol', false],
  ['gpt-6-terra', 'gpt-6-terra', false],
  ['gpt-6-luna', 'gpt-6-luna', false],
  ['gpt-6.3', 'gpt-6.3-astra', true],
  ['gpt-6.2', 'gpt-6.2-sol', true],
  ['gpt-6.1', 'gpt-6.1-sol', true],
  ['gpt-6', 'gpt-6-sol', true],
  ['gpt-5.6-sol', 'gpt-5.6-sol', true],
  ['gpt-5.6-terra', 'gpt-5.6-terra', true],
  ['gpt-5.6-luna', 'gpt-5.6-luna', true],
  ['gpt-5.5', 'gpt-5.5', false],
  ['gpt-5.4-mini', 'gpt-5.4-mini', false],
  ['gpt-5.4', 'gpt-5.4', false],
  ['codex-auto-review', 'codex-auto-review', false],
  ['gpt-5.3-codex', 'gpt-5.3-codex', false],
  ['gpt-5.2-codex', 'gpt-5.2-codex', false],
  ['gpt-5.2', 'gpt-5.2', false],
  ['gpt-5.1-codex', 'gpt-5.1-codex', false],
  ['gpt-5.1', 'gpt-5.1', false],
  ['gpt-5-codex', 'gpt-5-codex', false],
  ['gpt-5-mini', 'gpt-5-mini', false],
  ['gpt-5-nano', 'gpt-5-nano', false],
  ['gpt-5', 'gpt-5', true],
  ['codex-mini', 'codex-mini', false],
  ['gpt-4.1-mini', 'gpt-4.1-mini', false],
  ['gpt-4.1', 'gpt-4.1', false],
  ['gpt-4o', 'gpt-4o', false],
  ['o4-mini', 'o4-mini', false],
  ['o3', 'o3', false],
  ['claude-opus-5-6', 'claude-opus-5-6', false],
  ['claude-opus-5.6', 'claude-opus-5-6', false],
  ['claude-sonnet-5-6', 'claude-sonnet-5-6', false],
  ['claude-sonnet-5.6', 'claude-sonnet-5-6', false],
  ['claude-opus-5-5', 'claude-opus-5-5', false],
  ['claude-opus-5.5', 'claude-opus-5-5', false],
  ['claude-sonnet-5-5', 'claude-sonnet-5-5', false],
  ['claude-sonnet-5.5', 'claude-sonnet-5-5', false],
  ['claude-opus-5', 'claude-opus-5', false],
  ['claude-sonnet-5', 'claude-sonnet-5', false],
  ['claude-opus-4-8', 'claude-opus-4-8', false],
  ['claude-opus-4.8', 'claude-opus-4-8', false],
  ['claude-sonnet-4-8', 'claude-sonnet-4-8', false],
  ['claude-sonnet-4.8', 'claude-sonnet-4-8', false],
  ['claude-opus-4-7', 'claude-opus-4-7', false],
  ['claude-opus-4.7', 'claude-opus-4-7', false],
  ['claude-sonnet-4-7', 'claude-sonnet-4-7', false],
  ['claude-sonnet-4.7', 'claude-sonnet-4-7', false],
  ['claude-opus-4-6', 'claude-opus-4-6', false],
  ['claude-opus-4.6', 'claude-opus-4-6', false],
  ['claude-sonnet-4-6', 'claude-sonnet-4-6', false],
  ['claude-sonnet-4.6', 'claude-sonnet-4-6', false],
  ['claude-opus-4-5', 'claude-opus-4-5', false],
  ['claude-opus-4.5', 'claude-opus-4-5', false],
  ['claude-sonnet-4-5', 'claude-sonnet-4-5', false],
  ['claude-sonnet-4.5', 'claude-sonnet-4-5', false],
  ['claude-haiku-4-5', 'claude-haiku-4-5', false],
  ['claude-haiku-4.5', 'claude-haiku-4-5', false],
  ['claude-opus-4', 'claude-opus-4', false],
  ['claude-sonnet-4', 'claude-sonnet-4', false],
  ['claude-3-7-sonnet', 'claude-3-7-sonnet', false],
  ['claude-3.7-sonnet', 'claude-3-7-sonnet', false],
  ['claude-3-5-sonnet', 'claude-3-5-sonnet', false],
  ['claude-3.5-sonnet', 'claude-3-5-sonnet', false],
  ['claude-3-5-haiku', 'claude-3-5-haiku', false],
  ['claude-3.5-haiku', 'claude-3-5-haiku', false],
  ['claude-fable-5', 'claude-fable-5', false],
  ['gemini-4-helium', 'gemini-helium', false],
  ['gemini-helium', 'gemini-helium', false],
  ['gemini-4-neon', 'gemini-4-neon', false],
  ['gemini-4-carbon', 'gemini-4-carbon', false],
  ['gemini-4-hydrogen-tiered', 'gemini-4-hydrogen-tiered', false],
  ['gemini-4-hydrogen', 'gemini-4-hydrogen', false],
  ['gemini-3.5-pro', 'gemini-3.5-pro', false],
  ['gemini-3.5-flash', 'gemini-3.5-flash', false],
  ['gemini-3-pro', 'gemini-3-pro', false],
  ['gemini-3-flash', 'gemini-3-flash', false],
  ['gemini-2.5-pro', 'gemini-2.5-pro', true],
  ['gemini-2.5-flash', 'gemini-2.5-flash', false],
  ['deepseek-v4.1-flash-offpeak', 'deepseek-v4.1-flash-offpeak', false],
  ['deepseek-v4.1-flash', 'deepseek-v4.1-flash', false],
  ['deepseek-v4-1-flash', 'deepseek-v4.1-flash', false],
  ['deepseek-v4-pro', 'deepseek-v4-pro', false],
  ['deepseek-v4', 'deepseek-v4', false],
  ['deepseek-flash', 'deepseek-flash', false],
  ['deepseek-reasoner', 'deepseek-reasoner', false],
  ['deepseek-r1', 'deepseek-reasoner', false],
  ['deepseek-chat', 'deepseek-chat', false],
  ['deepseek-v3', 'deepseek-chat', false],
  ['grok-4', 'grok-4', false],
  ['grok-3', 'grok-3', false],
]);

const LEGACY_ALIASES = Object.freeze(Object.assign(Object.create(null), {
  antigravity: 'gemini-2.5-pro',
  claude: 'claude-3-5-sonnet',
  codex: 'gpt-5.6-sol',
  codex_proxy: 'gpt-5.6-sol',
  cursor: 'gpt-5.6-sol',
}));

export function normalizeModelId(raw = '') {
  const id = String(raw || '').trim().toLowerCase().split('/').at(-1) || '';
  if (!id || id.includes('@') || /\s/.test(id)) return { id: 'unknown', estimated: true };
  if (id === 'gpt-5.6') return { id: 'gpt-5.6-sol', estimated: false };
  if (EXACT_VERIFIED_MODELS.has(id)) return { id, estimated: false };
  if (Object.hasOwn(LEGACY_ALIASES, id)) return { id: String(LEGACY_ALIASES[id]), estimated: true };
  if (Object.hasOwn(MODEL_PRICING, id) && id !== 'default') return { id, estimated: true };
  for (const [prefix, canonical, estimated] of MODEL_PREFIX_RULES) {
    if (id === prefix || id.startsWith(`${prefix}-`) || id.startsWith(`${prefix}_`) || id.startsWith(`${prefix}.`) || id.startsWith(`${prefix}:`)) {
      return { id: String(canonical), estimated: Boolean(estimated) };
    }
  }
  return { id: 'unknown', estimated: true };
}

function usageValue(tier, key) {
  const value = Number(tier?.[key]);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function tierCost(tier, prices, multiplier = 1) {
  return (
    usageValue(tier, 'net_new_input') * prices.input * multiplier
    + usageValue(tier, 'cache_read') * prices.cacheRead * multiplier
    + usageValue(tier, 'cache_write') * prices.cacheWrite * multiplier
    + usageValue(tier, 'output') * prices.output * (multiplier === 1 ? 1 : 1.5)
  ) / 1_000_000;
}

export function priceUsage(model, pricingTiers = {}) {
  const normalized = normalizeModelId(model);
  // Honor the published methodology: unmatched/unknown models fall back to
  // MODEL_PRICING.default ($1/$4), never silently to the $4/$20 flagship tier.
  const prices = Object.hasOwn(MODEL_PRICING, normalized.id)
    ? MODEL_PRICING[normalized.id]
    : MODEL_PRICING.default;
  const longMultiplier = (normalized.id.startsWith('gpt-5.6-') || normalized.id.startsWith('gpt-6')) ? 2 : 1;
  const usd = tierCost(pricingTiers.base, prices) + tierCost(pricingTiers.long, prices, longMultiplier);
  return { usd, estimated: normalized.estimated };
}
