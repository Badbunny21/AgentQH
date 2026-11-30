import test from 'node:test';
import assert from 'node:assert/strict';
import { authCallbackUrl, safeInternalPath } from '../website/lib/authRedirect.ts';

test('auth return paths stay on this site', () => {
  assert.equal(safeInternalPath('/app/tasks'), '/app/tasks');
  assert.equal(safeInternalPath('//evil.example'), '/app');
  assert.equal(safeInternalPath('https://evil.example'), '/app');
  assert.equal(safeInternalPath('/\\evil'), '/app');
  const url = authCallbackUrl('https://preview.example', '/login/reset');
  assert.equal(url, 'https://preview.example/auth/callback?next=%2Flogin%2Freset');
});
