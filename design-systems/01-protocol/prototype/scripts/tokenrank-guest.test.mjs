import assert from 'node:assert/strict';
import test from 'node:test';

import { sanitizeGuestName } from '../src/pages/api/rank/guest.ts';

test('sanitizeGuestName accepts normal Chinese/English nicknames and rejects invalid or reserved inputs', () => {
  assert.deepEqual(sanitizeGuestName('  阿明  '), { ok: true, name: '阿明' });
  assert.deepEqual(sanitizeGuestName('Alex_Dev'), { ok: true, name: 'Alex_Dev' });
  assert.deepEqual(sanitizeGuestName('<b>Test</b>'), { ok: true, name: 'bTest/b' });

  assert.equal(sanitizeGuestName('a').ok, false);
  assert.equal(sanitizeGuestName('   ').ok, false);
  assert.equal(sanitizeGuestName('a'.repeat(25)).ok, false);
  assert.equal(sanitizeGuestName('!!!').ok, false);
  assert.equal(sanitizeGuestName('Admin').ok, false);
  assert.equal(sanitizeGuestName('T Salon').ok, false);
  assert.equal(sanitizeGuestName(null).ok, false);
});
