import type { APIRoute } from 'astro';

export const GET: APIRoute = () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="168" height="36" viewBox="0 0 168 36" fill="none" role="img" aria-label="Featured on T Salon">
  <rect x="0.5" y="0.5" width="167" height="35" rx="18" fill="#1D1F23" stroke="#343842"/>
  <g transform="translate(12, 8) scale(0.039)">
    <path d="M346.7 103.2 165.2 179.7v32l181.5 77.2v-34.2l-142-59 142-58.2zM165.2 224.2v34.2l141.8 58.4-141.8 59V410l181.5-77.5v-31.8z" fill="#FFFFFF"/>
  </g>
  <text x="38" y="14.5" fill="#A6AAB4" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-size="8.5" font-weight="500" letter-spacing="0.06em">FEATURED ON</text>
  <text x="38" y="26.5" fill="#FFFFFF" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-size="12" font-weight="700" letter-spacing="-0.02em">T Salon Tools</text>
  <circle cx="152" cy="18" r="3.5" fill="#E54826"/>
</svg>`;
  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=604800',
    },
  });
};
