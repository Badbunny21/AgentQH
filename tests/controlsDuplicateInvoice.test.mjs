import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuplicateInvoiceAssignmentText,
  computeExpectedFromSource,
  CONTROL_MARKER,
  correctDuplicateInvoiceFixture,
  evaluateDuplicateInvoice,
  formatUsdFromCents,
  incorrectDuplicateInvoiceFixture,
  SYNTHETIC_INVOICE_ROWS,
} from '../supabase/functions/_shared/controls/duplicateInvoice.ts';
import { buildWorkReceipt } from '../supabase/functions/_shared/executionContract.ts';

test('expected totals are computed from the source rows, not hardcoded constants', () => {
  const expected = computeExpectedFromSource(SYNTHETIC_INVOICE_ROWS);
  assert.equal(SYNTHETIC_INVOICE_ROWS.length, 10);
  assert.equal(expected.totalEntries, 10);
  assert.equal(expected.uniqueInvoices, 8);
  assert.deepEqual(expected.duplicateInvoiceIds, ['INV-1002', 'INV-1005']);
  assert.equal(expected.totalRecordedExpensesCents, SYNTHETIC_INVOICE_ROWS.reduce((sum, row) => sum + row.amountCents, 0));
  assert.equal(expected.potentialDuplicateExpensesCents, 120000 + 25000);
  assert.equal(expected.adjustedExpensesCents, expected.totalRecordedExpensesCents - expected.potentialDuplicateExpensesCents);
  assert.equal(formatUsdFromCents(expected.totalRecordedExpensesCents), '6040.00');
  assert.equal(formatUsdFromCents(expected.potentialDuplicateExpensesCents), '1450.00');
  assert.equal(formatUsdFromCents(expected.adjustedExpensesCents), '4590.00');
});

test('a correct structured response passes without becoming a claim of total correctness', () => {
  const result = evaluateDuplicateInvoice(correctDuplicateInvoiceFixture(), {
    sourceRows: SYNTHETIC_INVOICE_ROWS,
    evaluatedAt: '2026-11-29T20:00:00Z',
  });
  assert.equal(result.status, 'passed');
  assert.equal(result.reviewRequired, false);
  assert.match(result.note, /does not prove/);
  assert.equal(result.checks.every(check => check.outcome === 'match'), true);
});

test('an incorrect financial total fails while execution can still be complete', () => {
  const payload = correctDuplicateInvoiceFixture();
  payload.totalRecordedExpenses = '9999.00';
  const result = evaluateDuplicateInvoice(payload, { sourceRows: SYNTHETIC_INVOICE_ROWS });
  assert.equal(result.status, 'failed');
  assert.equal(result.reviewRequired, true);
  assert.ok(result.checks.some(check => check.id === 'total_recorded' && check.outcome === 'mismatch'));
});

test('a missing duplicate entry fails', () => {
  const payload = correctDuplicateInvoiceFixture();
  payload.duplicateInvoiceIds = ['INV-1002'];
  const result = evaluateDuplicateInvoice(payload, { sourceRows: SYNTHETIC_INVOICE_ROWS });
  assert.equal(result.status, 'failed');
  assert.ok(result.checks.some(check => check.id === 'duplicate_ids' && check.outcome === 'mismatch'));
});

test('incorrect duplicate identifiers fail', () => {
  const payload = correctDuplicateInvoiceFixture();
  payload.duplicateInvoiceIds = ['INV-1002', 'INV-1999'];
  const result = evaluateDuplicateInvoice(payload, { sourceRows: SYNTHETIC_INVOICE_ROWS });
  assert.equal(result.status, 'failed');
});

test('missing required fields fail', () => {
  const result = evaluateDuplicateInvoice({ totalEntries: 10 }, { sourceRows: SYNTHETIC_INVOICE_ROWS });
  assert.equal(result.status, 'failed');
  assert.equal(result.parseError, 'result_missing_fields');
});

test('invalid monetary amounts fail', () => {
  const payload = correctDuplicateInvoiceFixture();
  payload.adjustedExpenses = '-10.00';
  const result = evaluateDuplicateInvoice(payload, { sourceRows: SYNTHETIC_INVOICE_ROWS });
  assert.equal(result.status, 'failed');
  assert.ok(result.checks.some(check => check.id === 'adjusted_expenses' && check.outcome === 'missing'));
});

test('a malformed structured response fails', () => {
  const result = evaluateDuplicateInvoice('thanks, looks good', { sourceRows: SYNTHETIC_INVOICE_ROWS });
  assert.equal(result.status, 'failed');
  assert.equal(result.parseError, 'result_malformed_json');
});

test('a missing source dataset is unavailable, never passed', () => {
  const result = evaluateDuplicateInvoice(correctDuplicateInvoiceFixture(), { sourceRows: null });
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reviewRequired, true);
});

test('the labeled incorrect fixture fails and stays marked as a fixture', () => {
  const result = evaluateDuplicateInvoice(incorrectDuplicateInvoiceFixture(), {
    sourceRows: SYNTHETIC_INVOICE_ROWS,
    demonstrationFixture: true,
  });
  assert.equal(result.status, 'failed');
  assert.equal(result.demonstrationFixture, true);
  assert.ok(result.discrepancies.length >= 1);
});

test('work receipts keep execution completed separate from a failed control', () => {
  const assignment = buildDuplicateInvoiceAssignmentText();
  assert.match(assignment, new RegExp(CONTROL_MARKER));
  assert.doesNotMatch(assignment, /6040\.00/);
  const agentResult = incorrectDuplicateInvoiceFixture();
  const built = buildWorkReceipt({
    recordedAt: '2026-11-29T20:00:00Z',
    controlOptions: { demonstrationFixture: true, agentResultOverride: agentResult },
    command: {
      id: '33333333-3333-4333-8333-3333333333c1',
      command: assignment,
      status: 'done',
      user_id: 'user-1',
      agent_id: 'agent-1',
      result: JSON.stringify(agentResult),
      created_at: '2026-11-29T19:50:00Z',
      started_at: '2026-11-29T19:51:00Z',
      completed_at: '2026-11-29T19:59:00Z',
    },
    agent: { id: 'agent-1', name: 'Ledger' },
    reports: [{
      id: 'r1',
      command_id: '33333333-3333-4333-8333-3333333333c1',
      agent_id: 'agent-1',
      kind: 'result',
      sequence: 1,
      message: JSON.stringify(agentResult),
      source: 'runtime_reported',
      recorded_at: '2026-11-29T19:59:00Z',
      step: { runtime: 'development-emulator' },
    }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.receipt.assignment.status, 'done');
  assert.equal(built.receipt.controls.status, 'failed');
  assert.equal(built.receipt.controls.reviewRequired, true);
  assert.match(built.receipt.text, /Execution status: completed/);
  assert.match(built.receipt.text, /Business validation: failed/);
  assert.equal(built.receipt.runtime.emulator, true);
});

test('assignments without the control marker stay not evaluated', () => {
  const built = buildWorkReceipt({
    recordedAt: '2026-11-29T20:00:00Z',
    command: {
      id: '33333333-3333-4333-8333-3333333333c2',
      command: 'Summarize the folder',
      status: 'done',
      user_id: 'user-1',
      agent_id: 'agent-1',
      result: 'Done',
      created_at: '2026-11-29T19:50:00Z',
      completed_at: '2026-11-29T19:59:00Z',
    },
    agent: { id: 'agent-1', name: 'Ledger' },
    reports: [{
      id: 'r1',
      command_id: '33333333-3333-4333-8333-3333333333c2',
      agent_id: 'agent-1',
      kind: 'result',
      sequence: 1,
      message: 'Done',
      source: 'runtime_reported',
      recorded_at: '2026-11-29T19:59:00Z',
      step: { runtime: 'hermes' },
    }],
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.receipt.controls.status, 'not_evaluated');
  assert.deepEqual(built.receipt.controls.results, []);
});
