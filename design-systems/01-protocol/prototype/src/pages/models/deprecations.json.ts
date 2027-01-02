import type { APIRoute } from 'astro';
import {
  DEPRECATIONS_VERIFIED_DATE,
  MODEL_DEPRECATIONS,
} from '../../data/model-deprecations';

export const prerender = true;

export const GET: APIRoute = () => {
  const payload = {
    name: 'T Salon Global AI Model Deprecation & Migration Schedule',
    verifiedAsOf: DEPRECATIONS_VERIFIED_DATE,
    license: 'CC-BY-4.0',
    source: 'https://www.tsalon.tech/en/models/deprecations/',
    count: MODEL_DEPRECATIONS.length,
    models: MODEL_DEPRECATIONS.map((m) => ({
      slug: m.slug,
      provider: m.provider,
      providerLabel: m.providerLabel,
      platform: m.platformEn,
      legacyIds: m.legacyIds,
      status: m.status,
      deprecatedDate: m.deprecatedDate,
      shutdownDate: m.shutdownDate,
      replacementId: m.replacementId,
      replacementAltIds: m.replacementAltIds,
      legacyPricingUsdPer1M: m.legacyPricing,
      replacementPricingUsdPer1M: m.replacementPricing,
      costDelta: m.costDeltaEn,
      officialDocUrl: m.officialDocUrl,
      migrationUrlZh: `https://www.tsalon.tech/models/migrate/${m.slug}/`,
      migrationUrlEn: `https://www.tsalon.tech/en/models/migrate/${m.slug}/`,
    })),
  };

  return new Response(JSON.stringify(payload, null, 2) + '\n', {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
