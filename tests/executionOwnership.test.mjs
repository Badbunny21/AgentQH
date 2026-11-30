import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeExecutionReport, generateLeaseToken, sha256Hex } from '../supabase/functions/_shared/commandProtocol.ts';

const tokenA = generateLeaseToken();
const tokenB = generateLeaseToken();
const hashA = await sha256Hex(tokenA);
const hashB = await sha256Hex(tokenB);
const future = new Date(Date.now() + 5 * 60 * 1000).toISOString();
const past = new Date(Date.now() - 1000).toISOString();
const SCOPED = ['ack', 'progress', 'result', 'error', 'stop'];

test('heartbeat reporting stays independently authenticated, no lease needed', () => {
  assert.deepEqual(authorizeExecutionReport({ kind: 'heartbeat', storedLeaseHash: null, leaseExpiresAt: null, offeredLeaseHash: null }), { ok: true });
});

test('missing lease token is rejected for every command-scoped report', () => {
  for (const kind of [...SCOPED, 'cancel_confirmed', 'lease']) {
    const r = authorizeExecutionReport({ kind, storedLeaseHash: hashA, leaseExpiresAt: future, offeredLeaseHash: null });
    assert.equal(r.ok, false, kind);
    assert.equal(r.error, 'lease_token_required', kind);
  }
});

test('an assignment with no active lease cannot receive reports', () => {
  for (const kind of SCOPED) {
    const r = authorizeExecutionReport({ kind, storedLeaseHash: null, leaseExpiresAt: null, offeredLeaseHash: hashA });
    assert.equal(r.ok, false, kind);
    assert.equal(r.error, 'lease_required', kind);
  }
});

test('a competing connector with the agent key but the wrong lease cannot report, complete or confirm', () => {
  for (const kind of [...SCOPED, 'cancel_confirmed', 'lease']) {
    const r = authorizeExecutionReport({ kind, storedLeaseHash: hashA, leaseExpiresAt: future, offeredLeaseHash: hashB });
    assert.equal(r.ok, false, kind);
    assert.equal(r.error, 'lease_held', kind);
    assert.equal(r.status, 409, kind);
  }
});

test('a stale owner loses an expired lease even with the right token', () => {
  for (const kind of SCOPED) {
    const r = authorizeExecutionReport({ kind, storedLeaseHash: hashA, leaseExpiresAt: past, offeredLeaseHash: hashA });
    assert.equal(r.ok, false, kind);
    assert.equal(r.error, 'lease_expired', kind);
  }
});

test('legitimate recovery: owner renews an expired lease, then reports', () => {
  const renew = authorizeExecutionReport({ kind: 'lease', storedLeaseHash: hashA, leaseExpiresAt: past, offeredLeaseHash: hashA });
  assert.equal(renew.ok, true);
  const progress = authorizeExecutionReport({ kind: 'progress', storedLeaseHash: hashA, leaseExpiresAt: future, offeredLeaseHash: hashA });
  assert.equal(progress.ok, true);
});

test('cancellation confirmation accepts the right lease even after expiry, never the wrong one', () => {
  assert.equal(authorizeExecutionReport({ kind: 'cancel_confirmed', storedLeaseHash: hashA, leaseExpiresAt: past, offeredLeaseHash: hashA }).ok, true);
  assert.equal(authorizeExecutionReport({ kind: 'cancel_confirmed', storedLeaseHash: hashA, leaseExpiresAt: past, offeredLeaseHash: hashB }).ok, false);
});

test('valid owner can acknowledge, report progress and submit the result while leased', () => {
  for (const kind of [...SCOPED, 'cancel_confirmed', 'lease']) {
    assert.equal(authorizeExecutionReport({ kind, storedLeaseHash: hashA, leaseExpiresAt: future, offeredLeaseHash: hashA }).ok, true, kind);
  }
});
