import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../supabase/functions/_shared/commandProtocol.ts';

test('report kinds map to statuses', () => {
  assert.equal(P.statusForReport('ack'), 'acknowledged');
  assert.equal(P.statusForReport('progress'), 'in_progress');
  assert.equal(P.statusForReport('result'), 'done');
  assert.equal(P.statusForReport('error'), 'failed');
  assert.equal(P.statusForReport('stop'), 'needs_review');
  assert.equal(P.statusForReport('heartbeat'), null);
});

test('closed commands reject reports with 409', () => {
  for (const s of ['done', 'failed', 'needs_review', 'cancelled']) {
    const r = P.checkReport('progress', s);
    assert.equal(r.ok, false);
    assert.equal(r.status, 409);
    assert.equal(r.error, 'command_already_closed');
  }
  assert.equal(P.checkReport('progress', 'claimed').ok, true);
  assert.equal(P.checkReport('heartbeat', null).ok, true);
});

test('agent key format and hashing', async () => {
  const k = P.generateAgentKey();
  assert.match(k, /^ahq_[0-9a-f]{48}$/);
  assert.equal(P.looksLikeAgentKey(k), true);
  assert.equal(P.looksLikeAgentKey('nope'), false);
  const h = await P.sha256Hex(k);
  assert.equal(h.length, 64);
  assert.notEqual(h, k);
});

test('staleness after 10 minutes without heartbeat', () => {
  const now = Date.parse('2026-10-05T12:00:00Z');
  assert.equal(P.isStale(null, now), true);
  assert.equal(P.isStale('2026-10-05T11:55:00Z', now), false);
  assert.equal(P.isStale('2026-10-05T11:49:00Z', now), true);
});

test('progress is clamped', () => {
  assert.equal(P.clampProgress(150), 100);
  assert.equal(P.clampProgress(-5), 0);
  assert.equal(P.clampProgress('x'), null);
});

test('filter values stay inside one equality and are not quoted', () => {
  const f = P.eqFilter('client_key', 'a,b&status=eq.x');
  // One query parameter, whatever the value contains.
  const params = [...new URLSearchParams(f)];
  assert.deepEqual(params, [['client_key', 'eq.a,b&status=eq.x']]);
  // Hosted PostgREST compares quotes literally after `eq.`, so none may be added.
  assert.equal(P.eqFilter('id', '3f0c1c1e-0000-4000-8000-000000000001'), 'id=eq.3f0c1c1e-0000-4000-8000-000000000001');
  assert.equal(P.eqFilter('api_key_hash', 'abc123').includes('%22'), false);
  assert.throws(() => P.eqFilter('id,user_id', 'x'), /invalid_filter_column/);
});

test('leases, cancellation confirmation, and unknown outcomes follow the recovery rules', () => {
  const now = Date.parse('2026-11-25T12:00:00Z');
  const held = { status: 'in_progress', lease_expires_at: '2026-11-25T12:04:00Z', submit_started_at: null, external_run_id: null, replay_offered_at: null };
  assert.equal(P.leaseRecoveryAction(held, now), 'active');
  assert.equal(P.leaseRecoveryAction({ ...held, lease_expires_at: '2026-11-25T11:00:00Z' }, now), 'release');
  assert.equal(P.leaseRecoveryAction({
    ...held, lease_expires_at: '2026-11-25T11:00:00Z', external_run_id: 'run_1',
  }, now), 'resume');
  assert.equal(P.leaseRecoveryAction({
    ...held, lease_expires_at: '2026-11-25T11:00:00Z', submit_started_at: '2026-11-25T11:55:00Z',
  }, now), 'wait');
  assert.equal(P.leaseRecoveryAction({
    ...held, lease_expires_at: '2026-11-25T11:00:00Z', submit_started_at: '2026-11-25T11:40:00Z',
  }, now), 'offer_replay');
  assert.equal(P.leaseRecoveryAction({
    ...held,
    lease_expires_at: '2026-11-25T11:00:00Z',
    submit_started_at: '2026-11-25T11:40:00Z',
    replay_offered_at: '2026-11-25T11:50:00Z',
  }, now), 'quarantine');
  assert.equal(P.checkReport('cancel_confirmed', 'cancelled').ok, true);
  assert.equal(P.checkReport('cancel_confirmed', 'in_progress').error, 'cancel_not_requested');
  assert.equal(P.checkReport('error', 'claimed', { failureClass: 'unknown_outcome' }).nextStatus, 'needs_review');
  assert.equal(P.checkReport('lease', 'done').error, 'command_already_closed');
  assert.equal(P.presenceFromHeartbeat('2026-11-25T11:40:00Z', now), 'expired');
  assert.equal(P.presenceFromHeartbeat('2026-11-25T11:55:00Z', now), 'online');
});

test('report text redacts key-shaped secrets and drops reasoning', () => {
  const key = 'ahq_' + 'ab'.repeat(24);
  assert.equal(P.redactUntrustedText(`use ${key} now`), 'use [redacted] now');
  const step = P.sanitizeStep({ token: 'sk-abcdefghijklmnopqrstuvwxyz', nested: { ok: true } });
  assert.equal(step.ok, true);
  assert.equal(step.value.token, '[redacted]');
  const hidden = P.sanitizeStep({ reasoning: 'private chain', note: 'visible' });
  assert.equal(hidden.ok, true);
  assert.equal('reasoning' in hidden.value, false);
  assert.equal(hidden.value.note, 'visible');
  const huge = P.sanitizeStep({ a: 'x'.repeat(3000), b: 'y'.repeat(3000), c: 'z'.repeat(3000), d: 'q'.repeat(3000) });
  assert.equal(huge.ok, false);
  assert.equal(huge.error, 'step_too_large');
});
