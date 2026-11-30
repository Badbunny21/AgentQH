import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildWorkReceipt, eventFromReport, normalizeCost, normalizeUsage, otelAttributes, unavailableCost,
} from '../supabase/functions/_shared/executionContract.ts';

test('missing usage and cost stay unavailable and are not stored as zero', () => {
  assert.equal(normalizeUsage(undefined).availability, 'unavailable');
  assert.equal(normalizeUsage(undefined).inputTokens, null);
  assert.equal(normalizeUsage({}).availability, 'unavailable');
  const measured = normalizeUsage({ input_tokens: 0, output_tokens: 4 });
  assert.equal(measured.availability, 'measured');
  assert.equal(measured.inputTokens, 0);
  assert.equal(measured.totalTokens, null);
  assert.deepEqual(normalizeCost(undefined), unavailableCost());
  assert.equal(normalizeCost({ amount: 0 }).availability, 'unavailable');
  assert.equal(normalizeCost({ amount: 0 }).amount, null);
  const priced = normalizeCost({
    availability: 'estimated',
    amount: '1.25',
    currency: 'USD',
    provider: 'openai',
    pricingSource: 'published-rate-card',
    recordedAt: '2026-11-25T12:00:00Z',
  });
  assert.equal(priced.availability, 'estimated');
  assert.equal(priced.amount, '1.25');
});

test('a work receipt is built only from recorded fields and does not claim verification', () => {
  const built = buildWorkReceipt({
    recordedAt: '2026-11-25T12:05:00Z',
    command: {
      id: '11111111-1111-4111-8111-111111111111',
      command: 'Summarize the inbox',
      status: 'done',
      user_id: 'user-1',
      agent_id: 'agent-1',
      result: 'Two messages need a reply.',
      created_at: '2026-11-25T12:00:00Z',
      started_at: '2026-11-25T12:01:00Z',
      completed_at: '2026-11-25T12:04:00Z',
      external_run_id: 'run_1',
    },
    agent: { id: 'agent-1', name: 'Hermes' },
    reports: [
      {
        id: 'e1', command_id: '11111111-1111-4111-8111-111111111111', agent_id: 'agent-1',
        kind: 'ack', message: 'Accepted', source: 'connector_observed', sequence: 1,
        recorded_at: '2026-11-25T12:01:00Z', step: { runtime: 'hermes', runId: 'run_1' },
      },
      {
        id: 'e2', command_id: '11111111-1111-4111-8111-111111111111', agent_id: 'agent-1',
        kind: 'result', message: 'Two messages need a reply.', source: 'runtime_reported', sequence: 2,
        recorded_at: '2026-11-25T12:04:00Z',
        step: { runtime: 'hermes', usageRecord: { inputTokens: 12, outputTokens: 4, provider: 'openai', model: 'gpt-5' } },
      },
    ],
  });
  assert.equal(built.ok, true);
  assert.match(built.receipt.text, /Not independently verified/);
  assert.equal(built.receipt.provenance.independentlyVerified, false);
  assert.equal(built.receipt.provenance.tamperEvident, false);
  assert.equal(built.receipt.requester.displayName.available, false);
  assert.equal(built.receipt.runtime.id, 'hermes');
  assert.equal(built.receipt.runtime.emulator, false);
  assert.equal(built.receipt.provenance.classification, 'runtime_reported');
  assert.match(built.receipt.text, /Evidence: runtime-reported\./);
  assert.equal(built.receipt.execution.externalRunId, 'run_1');
  assert.equal(built.receipt.usage.availability, 'measured');
  assert.equal(built.receipt.usage.inputTokens, 12);
  assert.equal(built.receipt.cost.availability, 'unavailable');
  assert.equal(built.receipt.artifacts.available, false);
  assert.equal(built.receipt.humanReview.status, 'not_requested');
  assert.deepEqual(built.receipt.events.map(event => event.eventType), ['ack', 'result']);
  assert.equal(built.receipt.events[0].source, 'connector_observed');
  assert.equal(built.receipt.events[1].source, 'runtime_reported');
  assert.equal(built.receipt.events[1].otel['gen_ai.operation.name'], 'invoke_agent');
  assert.equal(built.receipt.events[1].otel['gen_ai.usage.input_tokens'], 12);
  assert.equal(built.receipt.events[1].otel['gen_ai.input.messages'], undefined);
  const incomplete = buildWorkReceipt({
    recordedAt: '2026-11-25T12:05:00Z',
    command: {
      id: 'x', command: 'x', status: 'in_progress', user_id: 'user-1', agent_id: 'agent-1',
    },
    agent: { id: 'agent-1', name: null },
    reports: [],
  });
  assert.equal(incomplete.ok, false);
});

test('an emulator receipt says so in structured fields, not only in the result text', () => {
  const command = {
    id: '22222222-2222-4222-8222-222222222222', command: 'Anything', status: 'done',
    user_id: 'user-1', agent_id: 'agent-1', result: 'Looks like a real answer.',
  };
  const emulated = buildWorkReceipt({
    recordedAt: '2026-11-28T09:00:00Z',
    command,
    agent: { id: 'agent-1', name: 'Hermes' },
    reports: [{
      id: 'e1', command_id: command.id, agent_id: 'agent-1', kind: 'result', message: command.result,
      source: 'runtime_reported', sequence: 1, recorded_at: '2026-11-28T09:00:00Z',
      step: { runtime: 'development-emulator' },
    }],
  });
  assert.equal(emulated.ok, true);
  // The result text here does not mention the emulator. The receipt still must.
  assert.equal(emulated.receipt.runtime.emulator, true);
  assert.equal(emulated.receipt.provenance.classification, 'development_emulator');
  assert.match(emulated.receipt.provenance.note, /No agent runtime ran this assignment/);
  assert.match(emulated.receipt.text, /Runtime: development-emulator \(development emulator, not a live agent\)/);
  assert.match(emulated.receipt.text, /Evidence: development emulator\./);
  assert.doesNotMatch(emulated.receipt.text, /Evidence: runtime-reported/);

  // A result the connector wrote itself is not labeled as coming from the runtime.
  const observed = buildWorkReceipt({
    recordedAt: '2026-11-28T09:00:00Z',
    command,
    agent: { id: 'agent-1', name: 'Hermes' },
    reports: [{
      id: 'e1', command_id: command.id, agent_id: 'agent-1', kind: 'result', message: command.result,
      source: 'connector_observed', sequence: 1, recorded_at: '2026-11-28T09:00:00Z',
    }],
  });
  assert.equal(observed.receipt.runtime.emulator, false);
  assert.equal(observed.receipt.runtime.available, false);
  assert.equal(observed.receipt.provenance.classification, 'connector_observed');
  assert.match(observed.receipt.text, /Evidence: connector-observed\./);
});

test('events keep reporter time separate from the time AgentHQ recorded them', () => {
  const event = eventFromReport({
    id: 'e1', agent_id: 'agent-1', command_id: 'c1', kind: 'progress', message: 'working',
    source: 'connector_observed', occurred_at: '2026-11-25T11:59:00Z', recorded_at: '2026-11-25T12:00:01Z',
    sequence: 4,
  });
  assert.equal(event.schemaVersion, 1);
  assert.equal(event.occurredAt, '2026-11-25T11:59:00Z');
  assert.equal(event.recordedAt, '2026-11-25T12:00:01Z');
  assert.equal(event.sequence, 4);
  assert.equal(otelAttributes({ agentId: 'agent-1' })['gen_ai.agent.id'], 'agent-1');
});

test('the reliability migration keeps the queue in Postgres and isolates organizations', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261125160000_execution_reliability.sql', import.meta.url), 'utf8');
  assert.match(sql, /for update skip locked/i);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /is_org_member/);
  assert.match(sql, /availability = 'unavailable' and amount is null/);
  assert.doesNotMatch(sql, /pgmq|supabase_queues/i);
  assert.doesNotMatch(sql, /service_role['"]?\s*[:=]\s*['"]ey/);
});

test('negative and fractional token counts stay unavailable and zero stays zero', () => {
  assert.equal(normalizeUsage({ inputTokens: -5 }).availability, 'unavailable');
  assert.equal(normalizeUsage({ totalTokens: 1.6 }).availability, 'unavailable');
  assert.equal(normalizeUsage({ inputTokens: 0, outputTokens: 0 }).inputTokens, 0);
  assert.equal(normalizeUsage({ inputTokens: 10, outputTokens: 5 }).totalTokens, null);
  const negative = normalizeCost({
    availability: 'measured', amount: -1.25, currency: 'USD', provider: 'openai',
    pricingSource: 'card', recordedAt: '2026-11-25T12:00:00Z',
  });
  assert.equal(negative.availability, 'unavailable');
  assert.equal(normalizeCost({
    availability: 'measured', amount: '0.41', provider: 'openai',
    pricingSource: 'card', recordedAt: '2026-11-25T12:00:00Z',
  }).availability, 'unavailable');
  const estimated = normalizeCost({
    availability: 'estimated', amount: '1.25', currency: 'USD', provider: 'openai',
    pricingSource: 'card', recordedAt: '2026-11-25T12:00:00Z',
  });
  assert.equal(estimated.availability, 'estimated');
  assert.equal(estimated.amount, '1.25');
});

test('emulator evidence is not hidden by a later runtime, and a later result does not replace the accepted one', () => {
  const command = {
    id: '33333333-3333-4333-8333-333333333333', command: 'Mixed', status: 'done',
    user_id: 'user-1', agent_id: 'agent-1', result: 'Accepted answer',
  };
  const built = buildWorkReceipt({
    recordedAt: '2026-11-28T12:00:00Z',
    command,
    agent: { id: 'agent-1', name: 'Hermes' },
    reports: [
      {
        id: 'e1', command_id: command.id, agent_id: 'agent-1', kind: 'progress', sequence: 1,
        source: 'connector_observed', recorded_at: '2026-11-28T11:00:00Z',
        step: { runtime: 'development-emulator' },
      },
      {
        id: 'e2', command_id: command.id, agent_id: 'agent-1', kind: 'result', sequence: 2,
        message: 'Accepted answer', source: 'runtime_reported', recorded_at: '2026-11-28T11:05:00Z',
        step: { runtime: 'development-emulator', usageRecord: { inputTokens: 10, outputTokens: 5 } },
      },
      {
        id: 'e3', command_id: command.id, agent_id: 'agent-1', kind: 'result', sequence: 3,
        message: 'Conflicting later answer', source: 'runtime_reported', recorded_at: '2026-11-28T11:06:00Z',
        step: { runtime: 'hermes', usageRecord: { totalTokens: 99 }, costRecord: { availability: 'measured', amount: -1, currency: 'USD', provider: 'openai', pricingSource: 'card', recordedAt: '2026-11-28T11:06:00Z' } },
      },
    ],
  });
  assert.equal(built.ok, true);
  assert.equal(built.receipt.runtime.emulator, true);
  assert.equal(built.receipt.runtime.mixed, true);
  assert.equal(built.receipt.runtime.id, null);
  assert.deepEqual(built.receipt.runtime.ids, ['development-emulator', 'hermes']);
  assert.equal(built.receipt.provenance.classification, 'development_emulator');
  assert.match(built.receipt.text, /Not exclusively a live runtime/);
  assert.match(built.receipt.text, /Not independently verified/);
  assert.equal(built.receipt.result.text, 'Accepted answer');
  assert.equal(built.receipt.usage.inputTokens, 10);
  assert.equal(built.receipt.usage.totalTokens, null);
  assert.equal(built.receipt.cost.availability, 'unavailable');
});
