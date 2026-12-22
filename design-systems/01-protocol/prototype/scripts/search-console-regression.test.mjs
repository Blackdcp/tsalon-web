import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const root = process.cwd();
const require = createRequire(resolve(root, 'package.json'));
const { getTransformedRoutes } = require('@vercel/routing-utils');

test('historical T Chat and duplicate history URLs redirect cleanly to canonical destinations in both deployment roots', () => {
  for (const file of ['vercel.json', '../../../vercel.json']) {
    const config = JSON.parse(readFileSync(resolve(root, file), 'utf8'));
    const { routes, error } = getTransformedRoutes({ redirects: config.redirects, trailingSlash: config.trailingSlash });
    assert.equal(error, null);
    const tchat6Aliases = routes.filter(route => route.status === 308 && route.headers?.Location === '/talks/tchat-6/' && !route.has);
    for (const pathname of ['/en/articles/tchat-6', '/en/articles/tchat-6/']) {
      assert.ok(tchat6Aliases.some(route => new RegExp(route.src).test(pathname)), `${file}: missing redirect for ${pathname}`);
    }
    for (const pathname of ['/talks/tchat-6/', '/en/articles/tchat-60/', '/en/articles/tchat-6/extra/']) {
      assert.ok(tchat6Aliases.every(route => !new RegExp(route.src).test(pathname)), `${file}: alias captures ${pathname}`);
    }

    const legacyTalkRoutes = routes.filter(route => route.status === 308 && route.headers?.Location?.includes('/talks/tchat-') && route.src.includes('tchat-') && !route.has);
    for (const pathname of ['/articles/tchat-1', '/articles/tchat-1/', '/articles/tchat-17/']) {
      assert.ok(legacyTalkRoutes.some(route => new RegExp(route.src).test(pathname)), `${file}: missing legacy talk redirect for ${pathname}`);
    }
    for (const pathname of ['/articles/tchat-laolv-engineering-quality-recap/', '/talks/tchat-1/']) {
      assert.ok(legacyTalkRoutes.every(route => !new RegExp(route.src).test(pathname)), `${file}: legacy talk rule captures ${pathname}`);
    }

    const historyRoutes = routes.filter(route => route.status === 308 && route.headers?.Location === '/about/#history' && !route.has);
    for (const pathname of ['/history', '/history/']) {
      assert.ok(historyRoutes.some(route => new RegExp(route.src).test(pathname)), `${file}: missing redirect for ${pathname}`);
    }
    const enHistoryRoutes = routes.filter(route => route.status === 308 && route.headers?.Location === '/en/about/#history' && !route.has);
    for (const pathname of ['/en/history', '/en/history/']) {
      assert.ok(enHistoryRoutes.some(route => new RegExp(route.src).test(pathname)), `${file}: missing redirect for ${pathname}`);
    }
  }
});
