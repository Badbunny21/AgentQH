import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveRuntimeMode } from '../connectors/hermes/config.ts';

test('missing mode fails startup', () => {
  const r = resolveRuntimeMode({});
  assert.equal(r.ok, false);
  assert.match(r.error, /AGENTHQ_RUNTIME_MODE is required/);
});

test('unknown mode fails startup', () => {
  const r = resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'production' });
  assert.equal(r.ok, false);
  assert.match(r.error, /not a supported mode/);
});

test('hermes mode requires both runtime settings', () => {
  assert.equal(resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'hermes' }).ok, false);
  assert.equal(resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'hermes', HERMES_BASE_URL: 'http://127.0.0.1:8642' }).ok, false);
  assert.equal(resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'hermes', HERMES_API_KEY: 'x' }).ok, false);
});

test('hermes mode with valid settings resolves and never substitutes the emulator', () => {
  const r = resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'hermes', HERMES_BASE_URL: 'http://127.0.0.1:8642', HERMES_API_KEY: 'secret' });
  assert.deepEqual(r, { ok: true, mode: 'hermes', hermesUrl: 'http://127.0.0.1:8642', hermesKey: 'secret' });
});

test('hermes mode rejects malformed runtime URLs', () => {
  assert.equal(resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'hermes', HERMES_BASE_URL: 'notaurl', HERMES_API_KEY: 'x' }).ok, false);
  assert.equal(resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'hermes', HERMES_BASE_URL: 'ftp://x', HERMES_API_KEY: 'x' }).ok, false);
});

test('emulator mode is explicit and refuses ambiguous hermes settings', () => {
  assert.deepEqual(resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'emulator' }), { ok: true, mode: 'emulator' });
  const r = resolveRuntimeMode({ AGENTHQ_RUNTIME_MODE: 'emulator', HERMES_BASE_URL: 'http://127.0.0.1:8642', HERMES_API_KEY: 'x' });
  assert.equal(r.ok, false);
  assert.match(r.error, /never guesses/);
});
