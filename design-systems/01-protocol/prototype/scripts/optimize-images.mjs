import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = fileURLToPath(new URL('../', import.meta.url));
const publicImagesDir = join(siteRoot, 'public/images');
const require = createRequire(join(siteRoot, 'package.json'));
const sharp = require('sharp');

const QR_FILES = new Set([
  'connect/wechat-cooperation-qr.png',
  'connect/wechat-official.jpg',
  'connect/wechat-cooperation.jpeg',
]);

const BRAND_LOGO_FILES = new Set([
  'logo-dark.png',
  'logo-white.png',
  'share-logo.jpg',
]);

const SKIP_DIRS = new Set(['avatars']);

function walkImages(dir, list = []) {
  if (!existsSync(dir)) return list;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walkImages(full, list);
    } else if (/\.(?:png|jpe?g)$/i.test(entry.name)) {
      list.push(full);
    }
  }
  return list;
}

const RESPONSIVE_PREFIXES = ['articles/', 'talks/', 'gallery/', 'events/', 'news/'];

async function processImage(filePath) {
  const rel = relative(publicImagesDir, filePath).replaceAll('\\', '/');
  const ext = extname(filePath).toLowerCase();
  const dir = dirname(filePath);
  const stem = basename(filePath, extname(filePath));
  const origStat = statSync(filePath);
  let origBytes = origStat.size;
  let savedOrig = 0;
  let generatedWebp = 0;
  let generatedThumb = 0;

  // 1. Special handling for WeChat QR codes: keep PNG/JPEG for WeChat long-press scan, cap to crisp 480px
  if (QR_FILES.has(rel)) {
    if (origBytes > 45 * 1024) {
      const buf = readFileSync(filePath);
      const meta = await sharp(buf).metadata();
      const pipeline = sharp(buf).rotate().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true });
      const out =
        ext === '.png'
          ? await pipeline.png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer()
          : await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
      if (out.length < origBytes * 0.85 && (meta.width ?? 0) > 0) {
        writeFileSync(filePath, out);
        savedOrig += origBytes - out.length;
      }
    }
    return { savedOrig, generatedWebp, generatedThumb };
  }

  // 2. Brand logos used in JSON-LD / OG fallbacks: slim oversized 4096px PNGs in-place while keeping format
  if (BRAND_LOGO_FILES.has(rel)) {
    if (origBytes > 60 * 1024) {
      const buf = readFileSync(filePath);
      const pipeline = sharp(buf).rotate().resize({ width: 1200, withoutEnlargement: true });
      const out =
        ext === '.png'
          ? await pipeline.png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer()
          : await pipeline.jpeg({ quality: 84, mozjpeg: true }).toBuffer();
      if (out.length < origBytes * 0.85) {
        writeFileSync(filePath, out);
        savedOrig += origBytes - out.length;
      }
    }
    return { savedOrig, generatedWebp, generatedThumb };
  }

  // Skip tiny images (< 24 KB) that don't benefit from extra variants
  if (origBytes < 24 * 1024) {
    return { savedOrig, generatedWebp, generatedThumb };
  }

  const webpPath = join(dir, `${stem}.webp`);
  const smWebpPath = join(dir, `${stem}-sm.webp`);
  const thumbWebpPath = join(dir, `${stem}-640w.webp`);
  const wantsThumb = RESPONSIVE_PREFIXES.some((prefix) => rel.startsWith(prefix));

  const webpFresh =
    (existsSync(webpPath) && statSync(webpPath).mtimeMs >= origStat.mtimeMs - 1000) ||
    (existsSync(smWebpPath) && !wantsThumb);
  const thumbFresh = !wantsThumb || (existsSync(thumbWebpPath) && statSync(thumbWebpPath).mtimeMs >= origStat.mtimeMs - 1000);
  const origNeedsSlim = origBytes > 195 * 1024;

  if (webpFresh && thumbFresh && !origNeedsSlim) {
    return { savedOrig, generatedWebp, generatedThumb };
  }

  const srcBuf = readFileSync(filePath);
  const meta = await sharp(srcBuf).metadata();
  const width = meta.width ?? 0;
  if (!width) return { savedOrig, generatedWebp, generatedThumb };

  // 3. Generate full-size WebP (max 1600px wide) for in-page <img> tags
  if (!existsSync(webpPath) || statSync(webpPath).mtimeMs < origStat.mtimeMs - 1000) {
    const webpBuf = await sharp(srcBuf)
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90, effort: 5, smartSubsample: true })
      .toBuffer();
    if (webpBuf.length < origBytes * 0.92) {
      writeFileSync(webpPath, webpBuf);
      generatedWebp++;
    }
  }

  // 4. Generate 640w responsive WebP for cards, spotlights, and archive thumbnails
  if (wantsThumb && width > 720 && (!existsSync(thumbWebpPath) || statSync(thumbWebpPath).mtimeMs < origStat.mtimeMs - 1000)) {
    const thumbBuf = await sharp(srcBuf)
      .rotate()
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 80, alphaQuality: 88, effort: 5, smartSubsample: true })
      .toBuffer();
    const fullSize = existsSync(webpPath) ? statSync(webpPath).size : origBytes;
    if (thumbBuf.length < fullSize * 0.85) {
      writeFileSync(thumbWebpPath, thumbBuf);
      generatedThumb++;
    }
  }

  // 5. Slim >195 KB originals in-place so og:image stays well under WeChat's 300 KB crawler limit without 404s
  if (origNeedsSlim) {
    const slimPipeline = sharp(srcBuf).rotate().resize({ width: 1600, withoutEnlargement: true });
    const slimBuf =
      ext === '.png'
        ? await slimPipeline.png({ compressionLevel: 9, palette: true, quality: 85, effort: 7 }).toBuffer()
        : await slimPipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    if (slimBuf.length < origBytes * 0.82) {
      writeFileSync(filePath, slimBuf);
      savedOrig += origBytes - slimBuf.length;
      origBytes = slimBuf.length;
      // Touch generated WebPs so their mtime stays >= slimmed original
      if (existsSync(webpPath)) writeFileSync(webpPath, readFileSync(webpPath));
      if (existsSync(thumbWebpPath)) writeFileSync(thumbWebpPath, readFileSync(thumbWebpPath));
    }
  }

  return { savedOrig, generatedWebp, generatedThumb };
}

const files = walkImages(publicImagesDir);
let totalSavedOrig = 0;
let totalWebp = 0;
let totalThumb = 0;

for (const fp of files) {
  try {
    const res = await processImage(fp);
    totalSavedOrig += res.savedOrig;
    totalWebp += res.generatedWebp;
    totalThumb += res.generatedThumb;
  } catch (err) {
    console.warn(`[optimize-images] skipped ${fp}:`, err.message);
  }
}

console.log(
  `optimize-images: scanned ${files.length} originals, generated ${totalWebp} WebPs + ${totalThumb} 640w WebPs, slimmed originals by ${(totalSavedOrig / 1024 / 1024).toFixed(2)} MB.`,
);
