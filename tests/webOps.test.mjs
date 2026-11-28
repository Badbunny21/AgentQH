import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agentPresence,
  attentionItems,
  commandMatches,
  filterByWorkspace,
  pickAgentStyle,
  runtimeUsage,
  summarizeOperations,
  COMMAND_STATUS_LABEL,
} from '../website/lib/ops.ts';

const now = Date.parse('2026-11-24T18:00:00Z');

test('a stored online status without a heartbeat is not shown as connected', () => {
  assert.equal(agentPresence({ status: 'online', lastHeartbeatAt: null }, now).label, 'No heartbeat');
  assert.equal(agentPresence({ status: 'online', lastHeartbeatAt: '2026-11-24T17:55:00Z' }, now).key, 'live');
  assert.equal(agentPresence({ status: 'online', lastHeartbeatAt: '2026-11-24T17:40:00Z' }, now).key, 'expired');
});

test('dashboard counts stored commands and does not invent cost or progress', () => {
  const summary = summarizeOperations(
    [
      { status: 'online', lastHeartbeatAt: '2026-11-24T17:58:00Z' },
      { status: 'online', lastHeartbeatAt: null },
      { status: 'offline', lastHeartbeatAt: '2026-11-24T12:00:00Z' },
    ],
    [
      { status: 'in_progress', updatedAt: '2026-11-24T17:00:00Z' },
      { status: 'done', updatedAt: '2026-11-24T16:00:00Z' },
      { status: 'done', updatedAt: '2026-11-23T16:00:00Z' },
      { status: 'failed', updatedAt: '2026-11-24T15:00:00Z' },
      { status: 'cancelled', updatedAt: '2026-11-24T15:00:00Z' },
    ],
    now,
  );
  assert.equal(summary.connected, 1);
  assert.equal(summary.noHeartbeat, 1);
  assert.equal(summary.heartbeatExpired, 1);
  assert.equal(summary.working, 1);
  assert.equal(summary.completedSinceUtcMidnight, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.stoppedInHq, 1);
  assert.equal(COMMAND_STATUS_LABEL.cancelled, 'Stopped in Agent HQ');
  assert.equal(runtimeUsage({ usage: { inputTokens: 3, outputTokens: 1 } }).cost, null);
  assert.equal(runtimeUsage({ note: 'no usage' }), null);
});

test('needs you lists failures, review, and expired heartbeats only', () => {
  const items = attentionItems({
    now,
    agents: [
      { id: 'a1', name: 'Hermes', status: 'online', lastHeartbeatAt: '2026-11-24T12:00:00Z' },
      { id: 'a2', name: 'New', status: 'offline', lastHeartbeatAt: null },
    ],
    commands: [
      { id: 'c1', agentId: 'a1', command: 'File the report', status: 'needs_review' },
      { id: 'c2', agentId: 'a1', command: 'Working', status: 'in_progress' },
    ],
    tasks: [
      { id: 't1', title: 'Board item', done: false, executionError: 'timeout' },
      { id: 't2', title: 'Fine', done: false, executionError: null },
    ],
  });
  assert.deepEqual(items.map(item => item.kind), ['review', 'heartbeat', 'failed']);
});

test('workspace filter and search use real fields only', () => {
  const ids = new Set(['a1']);
  const commands = filterByWorkspace([
    { id: 'c1', agentId: 'a1' },
    { id: 'c2', agentId: 'a2' },
    { id: 'c3', agentId: null },
  ], ids);
  assert.deepEqual(commands.map(command => command.id), ['c1']);
  assert.equal(commandMatches({ command: 'File the report', status: 'failed' }, 'report', 'failed'), true);
  assert.equal(commandMatches({ command: 'File the report', status: 'failed' }, 'report', 'done'), false);
  assert.equal(pickAgentStyle('Hermes').gradKey, pickAgentStyle('Hermes').gradKey);
});
