import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = join(siteRoot, 'public');
const targets = [join(siteRoot, 'dist/client'), join(siteRoot, '.vercel/output/static')];
const dimCache = new Map();
const variantCache = new Map();

// Keep WeChat QR images in native PNG/JPEG so WeChat built-in browser long-press scan works reliably
const PRESERVE_FORMAT_SRCS = new Set([
  '/images/connect/wechat-cooperation-qr.png',
  '/images/connect/wechat-official.jpg',
  '/images/connect/wechat-cooperation.jpeg',
]);

function parsePng(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function parseGif(buf) {
  if (buf.length < 10 || buf.toString('ascii', 0, 4) !== 'GIF8') return null;
  return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
}

function parseJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) break;
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset++];
    if (marker === 0xd8 || marker === 0x01) continue;
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 2 > buf.length) break;
    const len = buf.readUInt16BE(offset);
    if (len < 2 || offset + len > buf.length) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 < buf.length) {
      return {
        height: buf.readUInt16BE(offset + 3),
        width: buf.readUInt16BE(offset + 5),
      };
    }
    offset += len;
  }
  return null;
}

function parseWebp(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  if (chunk === 'VP8 ') {
    if (buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      return {
        width: buf.readUInt16LE(26) & 0x3fff,
        height: buf.readUInt16LE(28) & 0x3fff,
      };
    }
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  return null;
}

export function readLocalImageDimensions(src) {
  if (typeof src !== 'string' || !src.startsWith('/images/')) return null;
  const cleanSrc = decodeURIComponent(src.split(/[?#]/)[0]);
  if (dimCache.has(cleanSrc)) return dimCache.get(cleanSrc);

  const filePath = join(publicRoot, cleanSrc.replace(/^\/+/, ''));
  if (!existsSync(filePath)) {
    dimCache.set(cleanSrc, null);
    return null;
  }

  try {
    const buf = readFileSync(filePath);
    const dims = parsePng(buf) || parseJpeg(buf) || parseWebp(buf) || parseGif(buf);
    const valid = dims && dims.width > 0 && dims.height > 0 ? dims : null;
    dimCache.set(cleanSrc, valid);
    return valid;
  } catch {
    dimCache.set(cleanSrc, null);
    return null;
  }
}

function resolveOptimizedVariant(rawSrc) {
  const cleanSrc = decodeURIComponent(rawSrc.split(/[?#]/)[0]);
  if (variantCache.has(cleanSrc)) return variantCache.get(cleanSrc);

  if (PRESERVE_FORMAT_SRCS.has(cleanSrc)) {
    const result = { src: cleanSrc, thumbSrc: null };
    variantCache.set(cleanSrc, result);
    return result;
  }

  const stemSrc = cleanSrc.replace(/\.(?:png|jpe?g|webp)$/i, '');
  let bestSrc = cleanSrc;

  if (/\.(?:png|jpe?g)$/i.test(cleanSrc)) {
    const origPath = join(publicRoot, cleanSrc.replace(/^\/+/, ''));
    const webpSrc = `${stemSrc}.webp`;
    const webpPath = join(publicRoot, webpSrc.replace(/^\/+/, ''));
    if (existsSync(webpPath) && existsSync(origPath)) {
      if (statSync(webpPath).size < statSync(origPath).size) {
        bestSrc = webpSrc;
      }
    }
  }

  const thumbCandidate = `${stemSrc}-640w.webp`;
  const thumbPath = join(publicRoot, thumbCandidate.replace(/^\/+/, ''));
  const thumbSrc = bestSrc.endsWith('.webp') && existsSync(thumbPath) ? thumbCandidate : null;

  const result = { src: bestSrc, thumbSrc };
  variantCache.set(cleanSrc, result);
  return result;
}

function walkHtml(dir, list = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, list);
    else if (entry.name.endsWith('.html')) list.push(full);
  }
  return list;
}

function enrichHtmlImages(html) {
  let enriched = 0;
  let webpRewritten = 0;
  const next = html.replace(/<img\b[^>]*>/gi, (origTag) => {
    const srcMatch = /\bsrc=(["'])(\/images\/[^"']+)\1/i.exec(origTag);
    if (!srcMatch) return origTag;

    const quote = srcMatch[1];
    const origSrc = srcMatch[2];
    const isPortraitCrop = /\bstyle=["'][^"']*\b(?:left|top)\s*:/i.test(origTag);

    let tag = origTag;
    let activeSrc = origSrc;
    let activeThumb = null;

    if (!isPortraitCrop) {
      const { src, thumbSrc } = resolveOptimizedVariant(origSrc);
      activeSrc = src;
      activeThumb = thumbSrc;
      if (activeSrc !== origSrc) {
        tag = tag.replace(srcMatch[0], `src=${quote}${activeSrc}${quote}`);
        webpRewritten++;
      }
    }

    const hasWidth = /\bwidth=/i.test(tag);
    const hasHeight = /\bheight=/i.test(tag);
    const hasSrcset = /\bsrcset=/i.test(tag);
    const hasSizes = /\bsizes=/i.test(tag);
    const isHighPriority = /\bfetchpriority=["']high["']/i.test(tag);
    const dims = !isPortraitCrop ? readLocalImageDimensions(activeSrc) : null;

    const additions = [];
    if (!hasWidth && !hasHeight && dims) {
      additions.push(`width="${dims.width}"`, `height="${dims.height}"`);
    }
    if (activeThumb && !hasSrcset && dims && dims.width > 680) {
      const thumbDims = readLocalImageDimensions(activeThumb);
      const thumbW = thumbDims?.width ?? 640;
      additions.push(`srcset="${activeThumb} ${thumbW}w, ${activeSrc} ${dims.width}w"`);
      if (!hasSizes) {
        additions.push(
          isHighPriority
            ? 'sizes="(max-width: 1120px) 94vw, 1080px"'
            : 'sizes="(max-width: 760px) 92vw, 700px"',
        );
      }
    }
    if (!/\bdecoding=/i.test(tag)) {
      additions.push('decoding="async"');
    }
    if (!/\bloading=/i.test(tag) && !isHighPriority) {
      additions.push('loading="lazy"');
    }

    if (additions.length === 0 && tag === origTag) return origTag;
    enriched++;
    if (additions.length === 0) return tag;
    return tag.replace(/\s*\/?>$/, (ending) => ` ${additions.join(' ')}${ending}`);
  });
  return { html: next, enriched, webpRewritten };
}

let filesUpdated = 0;
let imagesEnriched = 0;
let imagesWebp = 0;
for (const dir of targets) {
  if (!existsSync(dir)) continue;
  for (const fp of walkHtml(dir)) {
    const orig = readFileSync(fp, 'utf8');
    const { html, enriched, webpRewritten } = enrichHtmlImages(orig);
    if (enriched > 0 || html !== orig) {
      writeFileSync(fp, html, 'utf8');
      filesUpdated++;
      imagesEnriched += enriched;
      imagesWebp += webpRewritten;
    }
  }
}

console.log(
  `postbuild-image-dims: enriched ${imagesEnriched} <img> tags (${imagesWebp} upgraded to WebP/srcset) across ${filesUpdated} HTML files.`,
);
