import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(existsSync('dist/client/index.html') ? 'dist/client' : 'dist');
if (!existsSync(join(root, 'index.html'))) throw new Error('No built homepage found.');
const serverRoutes = [];
const findServerRoutes = (directory) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) findServerRoutes(path);
    else if (/\.(astro|ts)$/.test(entry.name) && /export const prerender\s*=\s*false/.test(readFileSync(path, 'utf8'))) {
      const route = path.slice(resolve('src/pages').length + 1).replaceAll('\\', '/').replace(/\.(astro|ts)$/, '').replace(/(?:^|\/)index$/, '');
      const pattern = route.split('/').map((segment) => segment.startsWith('[') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/');
      serverRoutes.push(new RegExp(`^/${pattern}/?$`));
    }
  }
};
findServerRoutes(resolve('src/pages'));
const htmlFiles = [];
const walk = (directory) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.name.endsWith('.html')) htmlFiles.push(path);
  }
};
walk(root);

const errors = [];
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  // Browsers silently split nested links, breaking card and speaker navigation.
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  if (/<a(?:\s[^>]*)?>(?:(?!<\/a>)[\s\S])*?<a[\s>]/i.test(markup)) errors.push(`${file}: nested anchor`);
  const socialImage = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  if (socialImage) {
    const url = new URL(socialImage);
    if (url.hostname === 'www.tsalon.tech' && !existsSync(join(root, decodeURIComponent(url.pathname)))) {
      errors.push(`${file}: broken social image ${socialImage}`);
    }
  }
  const hrefs = [...html.matchAll(/\shref="([^"]+)"/g)].map((match) => match[1]);
  for (const href of hrefs) {
    if (/^(?:https?:|mailto:|tel:|javascript:)/.test(href)) continue;
    const [pathAndQuery, hash] = href.split('#');
    const rawPath = pathAndQuery.split('?')[0];
    if (serverRoutes.some((route) => route.test(rawPath))) continue;
    if (!rawPath && hash) {
      if (!new RegExp(`\\bid=["']${hash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(html)) errors.push(`${file}: missing local anchor #${hash}`);
      continue;
    }
    const relativeUrl = rawPath.startsWith('/') ? rawPath.slice(1) : join(dirname(file.slice(root.length + 1)), rawPath).replaceAll('\\', '/');
    const target = relativeUrl.endsWith('/') || !/\.[a-z0-9]+$/i.test(relativeUrl)
      ? join(root, relativeUrl, 'index.html')
      : join(root, relativeUrl);
    if (!existsSync(target)) {
      errors.push(`${file}: broken link ${href}`);
      continue;
    }
    if (hash && target.endsWith('.html')) {
      const targetHtml = readFileSync(target, 'utf8');
      if (!new RegExp(`\\bid=["']${hash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(targetHtml)) errors.push(`${file}: missing anchor ${href}`);
    }
  }
  const imgSrcs = [...html.matchAll(/<img\b[^>]*\s+src="([^"]+)"/gi)].map((match) => match[1]);
  for (const src of imgSrcs) {
    if (/^(?:https?:|data:)/.test(src)) continue;
    const rawPath = src.split(/[?#]/)[0];
    if (serverRoutes.some((route) => route.test(rawPath))) continue;
    const relativeUrl = rawPath.startsWith('/') ? rawPath.slice(1) : join(dirname(file.slice(root.length + 1)), rawPath).replaceAll('\\', '/');
    const target = join(root, decodeURIComponent(relativeUrl));
    if (!existsSync(target)) {
      errors.push(`${file}: broken image ${src}`);
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`Link check passed for ${htmlFiles.length} HTML pages.`);
