import test from 'node:test';
import assert from 'node:assert/strict';
import { authFailureMessage, isAuthNetworkFailure, unreachableAuthMessage } from '../website/lib/authErrors.ts';

const projectUrl = 'https://bucmsetslcfmgbqwvilb.supabase.co';

test('a browser Failed to fetch names the Supabase host and the paused-project cause', () => {
  const message = authFailureMessage(new TypeError('Failed to fetch'), projectUrl);
  assert.equal(isAuthNetworkFailure(new TypeError('Failed to fetch')), true);
  assert.match(message, /bucmsetslcfmgbqwvilb\.supabase\.co/);
  assert.match(message, /Failed to fetch/);
  assert.match(message, /same Supabase project as the mobile app/);
  assert.match(message, /paused project/);
  assert.notEqual(message, 'Failed to fetch');
});

test('credential and confirmation errors stay specific', () => {
  assert.equal(
    authFailureMessage({ name: 'AuthApiError', message: 'Invalid login credentials', status: 400 }, projectUrl),
    'Invalid login credentials',
  );
  assert.equal(
    authFailureMessage({ name: 'AuthApiError', message: 'Email not confirmed', status: 400 }, projectUrl),
    'Email not confirmed',
  );
  assert.equal(isAuthNetworkFailure({ name: 'AuthApiError', message: 'Invalid login credentials', status: 400 }), false);
});

test('a hostname lookup failure says the project does not resolve', () => {
  const message = unreachableAuthMessage(
    'bucmsetslcfmgbqwvilb.supabase.co',
    'getaddrinfo ENOTFOUND bucmsetslcfmgbqwvilb.supabase.co',
  );
  assert.match(message, /does not resolve/);
  assert.match(message, /bucmsetslcfmgbqwvilb\.supabase\.co/);
});
