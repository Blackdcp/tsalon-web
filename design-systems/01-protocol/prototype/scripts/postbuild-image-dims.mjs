import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = join(siteRoot, 'public');
const targets = [join(siteRoot, 'dist/client'), join(siteRoot, '.vercel/output/static')];
const dimCache = new Map();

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
  const next = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcMatch = /\bsrc=["'](\/images\/[^"']+)["']/i.exec(tag);
    if (!srcMatch) return tag;

    const hasWidth = /\bwidth=/i.test(tag);
    const hasHeight = /\bheight=/i.test(tag);
    // Preserve custom absolute-crop portrait images that calculate intrinsic ratios via inline style
    const isPortraitCrop = /\bstyle=["'][^"']*\b(?:left|top)\s*:/i.test(tag);

    const additions = [];
    if (!hasWidth && !hasHeight && !isPortraitCrop) {
      const dims = readLocalImageDimensions(srcMatch[1]);
      if (dims) {
        additions.push(`width="${dims.width}"`, `height="${dims.height}"`);
      }
    }
    if (!/\bdecoding=/i.test(tag)) {
      additions.push('decoding="async"');
    }
    if (!/\bloading=/i.test(tag) && !/\bfetchpriority=["']high["']/i.test(tag)) {
      additions.push('loading="lazy"');
    }

    if (additions.length === 0) return tag;
    enriched++;
    return tag.replace(/\s*\/?>$/, (ending) => ` ${additions.join(' ')}${ending}`);
  });
  return { html: next, enriched };
}

let filesUpdated = 0;
let imagesEnriched = 0;
for (const dir of targets) {
  if (!existsSync(dir)) continue;
  for (const fp of walkHtml(dir)) {
    const orig = readFileSync(fp, 'utf8');
    const { html, enriched } = enrichHtmlImages(orig);
    if (enriched > 0) {
      writeFileSync(fp, html, 'utf8');
      filesUpdated++;
      imagesEnriched += enriched;
    }
  }
}

console.log(`postbuild-image-dims: enriched ${imagesEnriched} <img> tags across ${filesUpdated} HTML files.`);
