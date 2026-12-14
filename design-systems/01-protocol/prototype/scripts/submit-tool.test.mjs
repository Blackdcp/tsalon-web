import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();

test('submit-tool API and Feishu Bitable integration preserve zero-cost config & fallback', () => {
  const api = readFileSync(resolve(root, 'src/pages/api/submit-tool.ts'), 'utf8');
  assert.match(api, /export const prerender = false/);
  assert.match(api, /submitToolToFeishu/);
  assert.match(api, /fallback:\s*'mailto'/);
  assert.match(api, /raw\.website/); // honeypot anti-spam
});

test('Feishu Bitable client uses official open.feishu.cn tenant token + bitable records API', () => {
  const client = readFileSync(resolve(root, 'src/lib/feishu-bitable.ts'), 'utf8');
  assert.match(client, /open-apis\/auth\/v3\/tenant_access_token\/internal/);
  assert.match(client, /open-apis\/bitable\/v1\/apps/);
  assert.match(client, /FEISHU_APP_ID/);
  assert.match(client, /FEISHU_BITABLE_TABLE_ID/);
  assert.match(client, /'状态':\s*'待审核'/);
});

test('tools badge endpoint outputs clean SVG with official T Salon mark', () => {
  const badge = readFileSync(resolve(root, 'src/pages/tools/badge.svg.ts'), 'utf8');
  assert.match(badge, /image\/svg\+xml/);
  assert.match(badge, /Featured on T Salon/);
  assert.match(badge, /T Salon Tools/);
});
