import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyFlight, tick } from '../connectors/hermes/loop.ts';
import { createHermesRuntime, hermesStartupLine, probeHermesRuntime } from '../connectors/hermes/runtime.ts';

function scriptedHq(handler) {
  const reports = [];
  return {
    reports,
    async poll() {
      return { commands: [], open: [command], cancellations: [] };
    },
    async report(input) {
      reports.push(input);
      if (input.kind !== 'result' && input.kind !== 'error' && input.kind !== 'stop' && input.kind !== 'cancel_confirmed') {
        return { ok: true };
      }
      return handler(input, reports.length);
    },
  };
}

const command = { id: 'c1', command: 'Summarize', lease_token: 'lease-1', status: 'in_progress' };

function resultRuntime() {
  let reads = 0;
  return {
    runtime: {
      id: 'hermes',
      supportsCancellation: true,
      idempotentSubmit: false,
      async submit() { return { runId: 'run-1' }; },
      async read() {
        reads += 1;
        return {
          type: 'result',
          message: 'Done once',
          usage: { availability: 'unavailable', inputTokens: null, outputTokens: null, totalTokens: null, cacheReadTokens: null, cacheWriteTokens: null, provider: null, model: null },
        };
      },
      async stop() { return { requested: false, confirmed: false }; },
    },
    reads: () => reads,
  };
}

test('a rejected result stays in flight and is not logged as accepted', async () => {
  const hq = scriptedHq(() => ({ ok: false, error: 'report_rejected' }));
  const { runtime, reads } = resultRuntime();
  const result = await tick({
    hq,
    runtime,
    inFlight: { c1: { ...emptyFlight('lease-1'), runId: 'run-1' } },
    now: 1_000,
  });
  assert.equal(result.inFlight.c1.pendingDelivery.kind, 'result');
  assert.equal(result.inFlight.c1.pendingDelivery.clientKey, 'result:c1');
  assert.equal(result.notes.some(note => note.event === 'result'), false);
  assert.equal(result.notes.some(note => note.detail.includes('accepted the result')), false);
  assert.ok(result.notes.some(note => note.event === 'result_not_accepted'));
  const again = await tick({ hq, runtime, inFlight: result.inFlight, now: 40_000 });
  assert.equal(again.inFlight.c1.pendingDelivery.clientKey, 'result:c1');
  assert.equal(reads(), 1);
});

test('a lost response is retried with the same key and does not run the runtime again', async () => {
  let calls = 0;
  const hq = scriptedHq(() => {
    calls += 1;
    if (calls === 1) throw new Error('socket hang up');
    return { ok: true, deduplicated: true };
  });
  const { runtime, reads } = resultRuntime();
  const first = await tick({
    hq,
    runtime,
    inFlight: { c1: { ...emptyFlight('lease-1'), runId: 'run-1' } },
    now: 1_000,
  });
  assert.equal(first.inFlight.c1.pendingDelivery.clientKey, 'result:c1');
  assert.equal(first.notes.some(note => note.event === 'delivery_retry'), true);
  const second = await tick({ hq, runtime, inFlight: first.inFlight, now: 40_000 });
  assert.equal(second.inFlight.c1, undefined);
  assert.equal(reads(), 1);
  const keys = hq.reports.filter(report => report.kind === 'result').map(report => report.clientKey);
  assert.deepEqual(keys, ['result:c1', 'result:c1']);
});

test('connector state keeps a pending result across a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenthq-flight-'));
  const file = join(dir, 'state.json');
  const pending = {
    kind: 'result',
    clientKey: 'result:c1',
    message: 'Done once',
    source: 'runtime_reported',
    step: { runtime: 'hermes' },
    attempts: 1,
    lastError: 'socket hang up',
  };
  writeFileSync(file, JSON.stringify({
    inFlight: { c1: { ...emptyFlight('lease-1'), runId: 'run-1', pendingDelivery: pending } },
  }));
  const loaded = JSON.parse(readFileSync(file, 'utf8')).inFlight.c1;
  let reads = 0;
  const runtime = {
    id: 'hermes',
    supportsCancellation: true,
    idempotentSubmit: false,
    async submit() { throw new Error('must not submit'); },
    async read() { reads += 1; throw new Error('must not read'); },
    async stop() { return { requested: false, confirmed: false }; },
  };
  const hq = scriptedHq(() => ({ ok: true, deduplicated: true }));
  const result = await tick({ hq, runtime, inFlight: { c1: { ...emptyFlight('lease-1'), ...loaded } }, now: 80_000 });
  assert.equal(reads, 0);
  assert.equal(result.inFlight.c1, undefined);
  assert.equal(hq.reports.some(report => report.kind === 'result' && report.clientKey === 'result:c1'), true);
});

test('a lost lease keeps the completed result and does not run the runtime again', async () => {
  const reports = [];
  const hq = {
    reports,
    async poll() {
      return { commands: [], open: [command], cancellations: [] };
    },
    async report(input) {
      reports.push(input);
      if (input.kind === 'lease') return { ok: false, error: 'lease_held' };
      return { ok: true };
    },
  };
  let reads = 0;
  const runtime = {
    id: 'hermes',
    supportsCancellation: true,
    idempotentSubmit: false,
    async submit() { throw new Error('must not submit'); },
    async read() { reads += 1; throw new Error('must not read'); },
    async stop() { return { requested: false, confirmed: false }; },
  };
  const pending = {
    kind: 'result',
    clientKey: 'result:c1',
    message: 'Done once',
    source: 'runtime_reported',
    step: { runtime: 'hermes' },
    attempts: 1,
    lastError: null,
  };
  const result = await tick({
    hq,
    runtime,
    inFlight: { c1: { ...emptyFlight('lease-1'), runId: 'run-1', pendingDelivery: pending } },
    now: 1_000,
  });
  assert.equal(reads, 0);
  assert.equal(result.inFlight.c1.pendingDelivery.message, 'Done once');
  assert.equal(result.notes.some(note => note.event === 'delivery_needs_review'), true);
  assert.equal(result.notes.some(note => note.event === 'result'), false);
});

test('Hermes startup distinguishes reachability from optional idempotency', async () => {
  const fetchFor = (status, body, fail) => async () => {
    if (fail) throw new Error('connect ECONNREFUSED');
    return new Response(body ? JSON.stringify(body) : 'not-json', { status, headers: { 'content-type': 'application/json' } });
  };
  const runtimeFor = (fetchImpl) => createHermesRuntime({ baseUrl: 'http://127.0.0.1:9', apiKey: 'k', fetchImpl });
  const unreachable = await probeHermesRuntime(runtimeFor(fetchFor(0, null, true)));
  assert.equal(unreachable.state, 'unreachable');
  assert.equal(hermesStartupLine(unreachable).ok, false);
  const auth = await probeHermesRuntime(runtimeFor(fetchFor(401, { error: 'unauthorized' }, false)));
  assert.equal(auth.state, 'authentication_failure');
  const missing = await probeHermesRuntime(runtimeFor(fetchFor(404, { error: 'nope' }, false)));
  assert.equal(missing.state, 'protocol_incompatible');
  const plain = await probeHermesRuntime(runtimeFor(fetchFor(200, { version: '0.23.4' }, false)));
  assert.equal(plain.state, 'reachable_authenticated');
  assert.equal(plain.idempotency, 'unavailable');
  assert.equal(hermesStartupLine(plain).ok, true);
  assert.match(hermesStartupLine(plain).line, /reachable and authenticated/);
  assert.doesNotMatch(hermesStartupLine(plain).line, /emulator/);
});
