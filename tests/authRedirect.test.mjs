import test from 'node:test';
import assert from 'node:assert/strict';
import { authCallbackUrl, callbackSession, safeInternalPath } from '../website/lib/authRedirect.ts';

test('auth return paths stay on this site', () => {
  assert.equal(safeInternalPath('/app/tasks'), '/app/tasks');
  assert.equal(safeInternalPath('//evil.example'), '/app');
  assert.equal(safeInternalPath('https://evil.example'), '/app');
  assert.equal(safeInternalPath('/\\evil'), '/app');
  const url = authCallbackUrl('https://preview.example', '/login/reset');
  assert.equal(url, 'https://preview.example/auth/callback?next=%2Flogin%2Freset');
});

test('a recovery fragment is a reset session, and the fragment is not required for PKCE', () => {
  const pkce = callbackSession('https://preview.example/auth/callback?code=abc&next=%2Fapp');
  assert.equal(pkce.code, 'abc');
  assert.equal(pkce.next, '/app');
  assert.equal(pkce.accessToken, '');
  const recovery = callbackSession('https://preview.example/auth/callback?next=%2Flogin%2Freset#access_token=token-a&refresh_token=token-b&type=recovery');
  assert.equal(recovery.type, 'recovery');
  assert.equal(recovery.next, '/login/reset');
  assert.equal(recovery.accessToken, 'token-a');
  assert.equal(recovery.refreshToken, 'token-b');
});
