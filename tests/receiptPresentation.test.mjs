import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCost, formatUsage } from '../website/lib/receiptMetrics.ts';

test('missing usage and cost stay unavailable, never zero', () => {
  assert.equal(formatUsage({ availability: 'unavailable' }), 'Not reported');
  assert.equal(formatUsage({}), 'Not reported');
  assert.equal(formatCost({ availability: 'unavailable' }), 'Not reported');
  assert.equal(formatCost({}), 'Not reported');
});

test('valid zero values remain zero', () => {
  assert.equal(formatUsage({ availability: 'measured', totalTokens: 0 }), '0 tokens');
  assert.equal(formatCost({ availability: 'measured', amount: '0', currency: 'USD' }), '0 USD');
  assert.equal(formatCost({ availability: 'measured', amount: 0, currency: 'USD' }), '0 USD');
});

test('measured values are shown, not reported as unreported', () => {
  assert.equal(formatUsage({ availability: 'measured', totalTokens: 1234 }), '1234 tokens');
  assert.equal(formatUsage({ availability: 'measured', inputTokens: 10, outputTokens: 5 }), 'in 10, out 5');
  assert.equal(formatUsage({ availability: 'measured', inputTokens: 10 }), '10 input tokens');
  assert.equal(formatUsage({ availability: 'measured', totalTokens: -5 }), 'Not reported');
  assert.equal(formatUsage({ availability: 'measured', totalTokens: 1.5 }), 'Not reported');
  assert.equal(formatUsage({ availability: 'measured', inputTokens: 1.6, outputTokens: 2 }), '2 output tokens');
  assert.equal(formatCost({ availability: 'measured', amount: '0.03', currency: 'USD' }), '0.03 USD');
});

test('estimated expense is shown and labeled as an estimate', () => {
  assert.equal(formatCost({ availability: 'estimated', amount: '1.25', currency: 'USD' }), '1.25 USD (estimated)');
});

test('a measured amount without a parseable value stays unreported', () => {
  assert.equal(formatCost({ availability: 'measured', amount: 'soon', currency: 'USD' }), 'Not reported');
  assert.equal(formatUsage({ availability: 'measured' }), 'Not reported');
});

test('negative and currency-less costs stay unreported', () => {
  assert.equal(formatCost({ availability: 'measured', amount: -1.25, currency: 'USD' }), 'Not reported');
  assert.equal(formatCost({ availability: 'measured', amount: '-1.25', currency: 'USD' }), 'Not reported');
  assert.equal(formatCost({ availability: 'measured', amount: '0.41' }), 'Not reported');
  assert.equal(formatCost({ availability: 'estimated', amount: '1.25', currency: 'USD' }), '1.25 USD (estimated)');
});
