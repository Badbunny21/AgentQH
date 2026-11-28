import test from 'node:test';
import assert from 'node:assert/strict';
import { tick } from '../connectors/hermes/loop.ts';
import { createEmulatorRuntime, createHermesRuntime, probeHermesIdempotency, RuntimeRequestError } from '../connectors/hermes/runtime.ts';

function memoryHq(polls) {
  const reports = [];
  let index = 0;
  return {
    reports,
    async poll() {
      const poll = polls[Math.min(index, polls.length - 1)];
      index += 1;
      return poll;
    },
    async report(input) {
      reports.push(input);
      return { ok: true, deduplicated: false };
    },
  };
}

const command = { id: 'c1', command: 'Summarize the inbox', created_at: '2026-11-24T00:00:00Z' };

test('emulator reports acceptance, activity, and a labeled result without a fake percent or cost', async () => {
  const hq = memoryHq([
    { commands: [command], open: [], cancellations: [] },
    { commands: [], open: [{ ...command, status: 'acknowledged' }], cancellations: [] },
  ]);
  const runtime = createEmulatorRuntime();
  const first = await tick({ hq, runtime, inFlight: {}, now: 1_000 });
  const second = await tick({ hq, runtime, inFlight: first.inFlight, now: 40_000 });
  const kinds = hq.reports.map(report => report.kind);
  assert.ok(kinds.includes('ack'));
  assert.ok(kinds.includes('progress'));
  assert.ok(kinds.includes('result'));
  const result = hq.reports.find(report => report.kind === 'result');
  assert.match(result.message, /^Development emulator/);
  assert.equal(result.step.cost, null);
  assert.equal('progress' in result, false);
  assert.equal(second.inFlight.c1, undefined);
});

test('Hermes adapter sends the runs contract and keeps token counts unpriced', async () => {
  const requests = [];
  const fetchImpl = async (url, init = {}) => {
    requests.push({ url, init });
    if (String(url).endsWith('/v1/runs') && init.method === 'POST') {
      return new Response(JSON.stringify({ run_id: 'run_1', status: 'started' }), { status: 202 });
    }
    return new Response(JSON.stringify({
      status: 'completed',
      output: 'Inbox summarized.',
      usage: { input_tokens: 12, output_tokens: 4 },
    }));
  };
  const runtime = createHermesRuntime({ baseUrl: 'http://127.0.0.1:8642', apiKey: 'local-test-key', fetchImpl });
  const hq = memoryHq([
    { commands: [command], open: [], cancellations: [] },
  ]);
  await tick({ hq, runtime, inFlight: {}, now: 1_000 });
  const created = requests.find(request => request.init.method === 'POST');
  assert.equal(created.init.headers['Idempotency-Key'], 'c1');
  assert.equal(created.init.headers.Authorization, 'Bearer local-test-key');
  assert.equal(JSON.parse(created.init.body).input, 'Summarize the inbox');
  const result = hq.reports.find(report => report.kind === 'result');
  assert.equal(result.message, 'Inbox summarized.');
  assert.equal(result.step.usage.inputTokens, 12);
  assert.equal(result.step.cost, null);
});

test('a user cancellation requests a runtime stop and does not invent confirmation', async () => {
  const runtime = createEmulatorRuntime();
  const submitted = await runtime.submit({ commandId: 'c1', command: 'Summarize the inbox' });
  const hq = memoryHq([
    { commands: [], open: [], cancellations: [{ id: 'c1' }] },
  ]);
  const result = await tick({
    hq,
    runtime,
    inFlight: { c1: { runId: submitted.runId, failures: 0, stopRequested: false } },
  });
  assert.equal(result.notes[0].event, 'stop_requested');
  assert.match(result.notes[0].detail, /not confirmed/i);
  assert.equal(hq.reports.some(report => report.kind === 'cancel_confirmed'), true);
  assert.equal(result.notes.some(note => note.event === 'cancel_confirmed'), true);
  assert.equal(result.inFlight.c1, undefined);
  const follow = await runtime.read(submitted.runId);
  assert.equal(follow.type, 'cancelled');
});

test('Hermes authentication failure is reported once and is not retried as a network blip', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  const runtime = createHermesRuntime({ baseUrl: 'http://127.0.0.1:8642', apiKey: 'bad', fetchImpl });
  const hq = memoryHq([{ commands: [command], open: [], cancellations: [] }]);
  const result = await tick({ hq, runtime, inFlight: {} });
  assert.equal(hq.reports.at(-1).kind, 'error');
  assert.equal(result.inFlight.c1, undefined);
  await assert.rejects(
    () => runtime.submit({ commandId: 'c2', command: 'x' }),
    (err) => err instanceof RuntimeRequestError && err.retryable === false,
  );
});

test('Hermes does not replay a lost submit until capabilities report a durable store', async () => {
  let posts = 0;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).endsWith('/v1/capabilities')) {
      return new Response(JSON.stringify({ features: { runs_idempotency: { supported: true, durable: false, retention_seconds: 86400 } } }));
    }
    if (String(url).endsWith('/v1/runs') && init.method === 'POST') {
      posts += 1;
      return new Response(JSON.stringify({ error: 'storage_unavailable' }), { status: 503 });
    }
    return new Response('{}', { status: 404 });
  };
  const runtime = createHermesRuntime({ baseUrl: 'http://127.0.0.1:8642', apiKey: 'local-test-key', fetchImpl });
  const verdict = await probeHermesIdempotency(runtime);
  assert.match(verdict, /will not be sent again/);
  assert.equal(runtime.idempotentSubmit, false);
  const hq = memoryHq([{ commands: [command], open: [], cancellations: [] }]);
  const result = await tick({ hq, runtime, inFlight: {}, now: 1_000 });
  assert.equal(posts, 1);
  assert.equal(result.inFlight.c1, undefined);
  assert.equal(hq.reports.at(-1).failureClass, 'unknown_outcome');
});

test('a lost Hermes response is replayed once after durable idempotency is confirmed', async () => {
  let posts = 0;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).endsWith('/v1/capabilities')) {
      return new Response(JSON.stringify({ features: { runs_idempotency: { supported: true, durable: true, retention_seconds: 86400 } } }));
    }
    if (String(url).endsWith('/v1/runs') && init.method === 'POST') {
      posts += 1;
      if (posts === 1) return new Response(JSON.stringify({ error: 'storage_unavailable' }), { status: 503 });
      return new Response(JSON.stringify({ run_id: 'run_replay', status: 'started' }), { status: 202 });
    }
    return new Response(JSON.stringify({ status: 'completed', output: 'Recovered.', usage: { input_tokens: 3, output_tokens: 1 } }));
  };
  const runtime = createHermesRuntime({ baseUrl: 'http://127.0.0.1:8642', apiKey: 'local-test-key', fetchImpl });
  const verdict = await probeHermesIdempotency(runtime);
  assert.match(verdict, /86400 seconds/);
  assert.equal(runtime.idempotentSubmit, true);
  const hq = memoryHq([
    { commands: [command], open: [], cancellations: [] },
    { commands: [], open: [{ ...command, status: 'in_progress' }], cancellations: [] },
  ]);
  const first = await tick({ hq, runtime, inFlight: {}, now: 1_000 });
  assert.equal(first.inFlight.c1.submitReplays, 1);
  assert.equal(hq.reports.some(report => report.failureClass === 'unknown_outcome'), false);
  const second = await tick({ hq, runtime, inFlight: first.inFlight, now: 40_000 });
  assert.equal(posts, 2);
  assert.equal(second.inFlight.c1, undefined);
  assert.equal(hq.reports.filter(report => report.kind === 'result').length, 1);
});

test('a runtime without idempotent submit does not retry an unknown submit', async () => {
  let submits = 0;
  const runtime = {
    id: 'development-emulator',
    supportsCancellation: false,
    idempotentSubmit: false,
    async submit() {
      submits += 1;
      throw new RuntimeRequestError('socket hang up', true, null);
    },
    async read() { throw new Error('not read'); },
    async stop() { return { requested: false, confirmed: false }; },
  };
  const hq = memoryHq([
    { commands: [command], open: [], cancellations: [] },
    { commands: [], open: [command], cancellations: [] },
  ]);
  const first = await tick({ hq, runtime, inFlight: {}, now: 1_000 });
  assert.equal(submits, 1);
  assert.equal(first.inFlight.c1, undefined);
  assert.equal(hq.reports.at(-1).failureClass, 'unknown_outcome');
  await tick({ hq, runtime, inFlight: {}, now: 40_000 });
  assert.equal(submits, 1);
});

test('an open assignment is not started unless this connector holds it, and a resumed run is not submitted again', async () => {
  let submits = 0;
  const runtime = {
    id: 'hermes',
    supportsCancellation: true,
    idempotentSubmit: true,
    async submit() { submits += 1; return { runId: 'run_should_not_happen' }; },
    async read() {
      return {
        type: 'result',
        message: 'Already finished.',
        usage: {
          availability: 'unavailable',
          inputTokens: null, outputTokens: null, totalTokens: null,
          cacheReadTokens: null, cacheWriteTokens: null, provider: null, model: null,
        },
      };
    },
    async stop() { return { requested: true, confirmed: false }; },
  };
  const ignored = memoryHq([{ commands: [], open: [command], resumed: [], replay: [], cancellations: [] }]);
  await tick({ hq: ignored, runtime, inFlight: {}, now: 1_000 });
  assert.equal(submits, 0);
  const resumed = memoryHq([{
    commands: [],
    open: [],
    resumed: [{ ...command, external_run_id: 'run_9', lease_token: 'lease-1' }],
    cancellations: [],
  }]);
  const result = await tick({ hq: resumed, runtime, inFlight: {}, now: 70_000 });
  assert.equal(submits, 0);
  assert.equal(resumed.reports.some(report => report.kind === 'result' && report.message === 'Already finished.'), true);
  assert.equal(result.inFlight.c1, undefined);
});
