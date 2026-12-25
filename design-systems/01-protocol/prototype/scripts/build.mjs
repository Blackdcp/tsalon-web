import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const siteRoot = fileURLToPath(new URL('../', import.meta.url));
const repositoryRoot = resolve(siteRoot, '../../..');
if (!existsSync(join(repositoryRoot, 'vercel.json'))) throw new Error('Cannot locate the deployment root.');

// Keep route-split minified CSS bundles in public/assets synchronized with assets/*.css via spec-compliant esbuild
const esbuild = createRequire(join(siteRoot, 'package.json'))('esbuild');
const minifyCss = (css) => esbuild.transformSync(css, { loader: 'css', minify: true }).code.trim();
const minifyJs = (js) => esbuild.transformSync(js, { loader: 'js', minify: true, target: 'es2020' }).code.trim();
const assetsDir = join(siteRoot, 'assets');
const publicAssetsDir = join(siteRoot, 'public/assets');
mkdirSync(publicAssetsDir, { recursive: true });
const compRaw = readFileSync(join(assetsDir, 'components.css'), 'utf8').replace(/@import\s+url\(['"]\.\/tokens\.css['"]\)\s*;/g, '');
const pagesRaw = readFileSync(join(assetsDir, 'pages.css'), 'utf8').replace(/@import\s+url\(['"]\.\/components\.css['"]\)\s*;/g, '');
writeFileSync(join(publicAssetsDir, 'subpages-legacy.min.css'), minifyCss(`${compRaw}\n${pagesRaw}`));
writeFileSync(join(publicAssetsDir, 'v2-tools.min.css'), minifyCss(readFileSync(join(assetsDir, 'v2-tools.css'), 'utf8')));
writeFileSync(join(publicAssetsDir, 'v2-articles.min.css'), minifyCss(readFileSync(join(assetsDir, 'v2-articles.css'), 'utf8')));
writeFileSync(join(publicAssetsDir, 'v2.min.js'), minifyJs(readFileSync(join(publicAssetsDir, 'v2.js'), 'utf8')));
const localOutput = join(siteRoot, '.vercel/output');
const deployOutput = join(repositoryRoot, '.vercel/output');
for (const target of [localOutput, deployOutput]) {
  const withinRepository = relative(repositoryRoot, target);
  if (withinRepository.startsWith('..') || !target.endsWith(join('.vercel', 'output'))) {
    throw new Error('Build output must stay inside this repository.');
  }
}
const run = (...args) => {
  const result = spawnSync(process.execPath, args, {
    cwd: siteRoot,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};
// Only generated output is replaced; local Vercel project settings are preserved.
rmSync(localOutput, { recursive: true, force: true });
run('scripts/optimize-images.mjs');
run('scripts/content-i18n-check.mjs');
run('node_modules/astro/bin/astro.mjs', 'check');
run('node_modules/astro/bin/astro.mjs', 'build');
run('scripts/postbuild-sitemap.mjs');
run('scripts/postbuild-image-dims.mjs');
run('scripts/site-locale-check.mjs');
run('scripts/site-heading-check.mjs');
run('scripts/site-markdown-check.mjs');
if (existsSync(localOutput)) {
  rmSync(deployOutput, { recursive: true, force: true });
  mkdirSync(dirname(deployOutput), { recursive: true });
  renameSync(localOutput, deployOutput);
}
