import type { APIRoute } from 'astro';

export const prerender = true;

export function badgeEmbeds(href: string) {
  const attr = (name: string, value: string) => `${name}="${value}"`;
  return (['dark', 'light'] as const).map((theme) => {
    const src = theme === 'dark' ? '/tools/badge.svg' : '/tools/badge-light.svg';
    const image = `<img ${attr('src', `https://www.tsalon.tech${src}`)} alt="Featured on T Salon" width="216" height="52" />`;
    return {
      theme,
      src,
      html: `<a ${attr('href', href)} target="_blank" rel="noopener">${image}</a>`,
      // Markdown links accept inline HTML, preserving the exact image size on GitHub.
      markdown: `[${image}](${href})`,
    };
  });
}

const obsidian = {
  top: '#17191E', bottom: '#0D0E12', border: '#2D313B',
  tileTop: '#22262F', tileBottom: '#16181F', tileBorder: '#363B47',
  kicker: '#B4B8C2', wordmark: '#FFFFFF', divider: '#353942',
  edge: '<path d="M4.7 4.7a11 11 0 0 1 7.8-3.2h191a11 11 0 0 1 7.8 3.2" stroke="#FFFFFF" stroke-opacity="0.12"/>',
};

export function badgeResponse(theme: typeof obsidian) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="216" height="52" viewBox="0 0 216 52" fill="none" role="img" aria-label="Featured on T Salon">
  <defs>
    <linearGradient id="plaque" x2="0" y2="1">
      <stop offset="0" stop-color="${theme.top}"/>
      <stop offset="1" stop-color="${theme.bottom}"/>
    </linearGradient>
    <linearGradient id="tile" x2="0" y2="1">
      <stop offset="0" stop-color="${theme.tileTop}"/>
      <stop offset="1" stop-color="${theme.tileBottom}"/>
    </linearGradient>
  </defs>
  <rect x=".5" y=".5" width="215" height="51" rx="12" fill="url(#plaque)" stroke="${theme.border}"/>
  ${theme.edge}
  <rect x="15" y="10" width="32" height="32" rx="8" fill="${theme.tileBorder}"/>
  <rect x="16" y="11" width="30" height="30" rx="7" fill="url(#tile)"/>
  <path d="M18.4 13.4a6.5 6.5 0 0 1 4.6-1.9h16a6.5 6.5 0 0 1 4.6 1.9" stroke="#FFFFFF" stroke-opacity=".1"/>
  <path fill="#FFFFFF" transform="translate(13.1 8) scale(.07)" d="M346.7 103.2 165.2 179.7v32l181.5 77.2v-34.2l-142-59 142-58.2zM165.2 224.2v34.2l141.8 58.4-141.8 59V410l181.5-77.5v-31.8z"/>
  <g font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', 'Segoe UI', sans-serif">
    <text x="61" y="20" fill="${theme.kicker}" font-size="8.5" font-weight="600" letter-spacing="0.11em">FEATURED ON</text>
    <text x="61" y="38" fill="${theme.wordmark}" font-size="15.5" font-weight="700" letter-spacing="-0.03em">T Salon</text>
  </g>
  <path d="M164.5 15v22" stroke="${theme.divider}"/>
  <path d="M185 31l10-10m-9 0h9v9" stroke="${theme.kicker}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=604800',
    },
  });
}

export const GET: APIRoute = () => badgeResponse(obsidian);
