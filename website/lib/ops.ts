/** Desktop operational helpers. Counts come from stored rows. Cost is never inferred. */

export const STALE_AFTER_MS = 10 * 60 * 1000;

export const COMMAND_STATUS_LABEL: Record<string, string> = {
  pending: 'Waiting for agent',
  claimed: 'Agent received it',
  acknowledged: 'Agent accepted',
  in_progress: 'Working',
  done: 'Done',
  failed: 'Failed',
  needs_review: 'Needs your review',
  cancelled: 'Stopped in Agent HQ',
};

export const OPEN_COMMAND_STATUSES = ['pending', 'claimed', 'acknowledged', 'in_progress'] as const;

const EMBLEMS = [
  'triStack', 'hexMesh', 'spark', 'grid', 'rings', 'crescent',
  'diamond', 'arrow', 'wave', 'quote', 'shield',
];
const GRADS = ['aa', 'bb', 'cc', 'ab', 'bc', 'ca'];

export const AGENT_GRADIENTS: Record<string, [string, string]> = {
  aa: ['#a3e635', '#a3e635'],
  bb: ['#22d3ee', '#22d3ee'],
  cc: ['#e879f9', '#e879f9'],
  ab: ['#a3e635', '#22d3ee'],
  bc: ['#22d3ee', '#e879f9'],
  ca: ['#e879f9', '#a3e635'],
};

export function pickAgentStyle(name: string): { emblem: string; gradKey: string } {
  const hash = (name.trim().toLowerCase() || 'agent')
    .split('')
    .reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return { emblem: EMBLEMS[hash % EMBLEMS.length], gradKey: GRADS[hash % GRADS.length] };
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AI';
  return parts.slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');
}

export interface PresenceInput {
  status: string;
  lastHeartbeatAt: string | null;
}

export function agentPresence(agent: PresenceInput, now = Date.now()): { key: 'live' | 'expired' | 'offline'; label: string } {
  const beat = agent.lastHeartbeatAt ? Date.parse(agent.lastHeartbeatAt) : Number.NaN;
  const fresh = Number.isFinite(beat) && now - beat <= STALE_AFTER_MS && now >= beat;
  if (fresh) {
    if (agent.status === 'busy') return { key: 'live', label: 'Busy' };
    if (agent.status === 'away') return { key: 'live', label: 'Away' };
    return { key: 'live', label: 'Connected' };
  }
  if (agent.lastHeartbeatAt) return { key: 'expired', label: 'Heartbeat expired' };
  return { key: 'offline', label: 'No heartbeat' };
}

export interface CommandRow {
  id: string;
  agentId: string;
  command: string;
  status: string;
  updatedAt: string;
  createdAt: string;
}

export interface DashboardSummary {
  agents: number;
  connected: number;
  heartbeatExpired: number;
  noHeartbeat: number;
  working: number;
  waiting: number;
  failed: number;
  needsReview: number;
  completedSinceUtcMidnight: number;
  stoppedInHq: number;
}

export function summarizeOperations(
  agents: readonly PresenceInput[],
  commands: readonly { status: string; updatedAt: string }[],
  now = Date.now(),
): DashboardSummary {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const midnight = start.getTime();
  const summary: DashboardSummary = {
    agents: agents.length,
    connected: 0,
    heartbeatExpired: 0,
    noHeartbeat: 0,
    working: 0,
    waiting: 0,
    failed: 0,
    needsReview: 0,
    completedSinceUtcMidnight: 0,
    stoppedInHq: 0,
  };
  for (const agent of agents) {
    const presence = agentPresence(agent, now);
    if (presence.key === 'live') summary.connected += 1;
    else if (presence.key === 'expired') summary.heartbeatExpired += 1;
    else summary.noHeartbeat += 1;
  }
  for (const command of commands) {
    if (command.status === 'claimed' || command.status === 'acknowledged' || command.status === 'in_progress') summary.working += 1;
    else if (command.status === 'pending') summary.waiting += 1;
    else if (command.status === 'failed') summary.failed += 1;
    else if (command.status === 'needs_review') summary.needsReview += 1;
    else if (command.status === 'cancelled') summary.stoppedInHq += 1;
    if (command.status === 'done') {
      const updated = Date.parse(command.updatedAt);
      if (!Number.isNaN(updated) && updated >= midnight) summary.completedSinceUtcMidnight += 1;
    }
  }
  return summary;
}

export interface AttentionItem {
  id: string;
  kind: 'failed' | 'review' | 'heartbeat';
  title: string;
  detail: string;
  href: string;
}

export function attentionItems(input: {
  agents: readonly { id: string; name: string; status: string; lastHeartbeatAt: string | null }[];
  commands: readonly { id: string; agentId: string; command: string; status: string }[];
  tasks: readonly { id: string; title: string; done: boolean; executionError: string | null }[];
  now?: number;
}): AttentionItem[] {
  const now = input.now ?? Date.now();
  const items: AttentionItem[] = [];
  for (const command of input.commands) {
    if (command.status !== 'failed' && command.status !== 'needs_review') continue;
    items.push({
      id: `command-${command.id}`,
      kind: command.status === 'failed' ? 'failed' : 'review',
      title: command.status === 'failed' ? 'Assignment failed' : 'Assignment needs review',
      detail: command.command,
      href: `/app/tasks/${command.id}`,
    });
  }
  for (const agent of input.agents) {
    if (agentPresence(agent, now).key !== 'expired') continue;
    items.push({
      id: `agent-${agent.id}`,
      kind: 'heartbeat',
      title: `${agent.name} lost connectivity`,
      detail: 'The last heartbeat is older than 10 minutes.',
      href: `/app/workforce/${agent.id}`,
    });
  }
  for (const task of input.tasks) {
    if (task.done || !task.executionError?.trim()) continue;
    items.push({
      id: `task-${task.id}`,
      kind: 'failed',
      title: 'Task board recorded an error',
      detail: task.title,
      href: `/app/tasks/${task.id}`,
    });
  }
  return items;
}

export function filterByWorkspace<T extends { id: string; agentId?: string | null }>(
  rows: readonly T[],
  agentIds: ReadonlySet<string> | null,
): T[] {
  if (!agentIds) return [...rows];
  return rows.filter(row => {
    if ('agentId' in row) return typeof row.agentId === 'string' && agentIds.has(row.agentId);
    return agentIds.has(row.id);
  });
}

export function commandMatches(command: { command: string; status: string }, query: string, status: string | null): boolean {
  if (status && command.status !== status) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return command.command.toLowerCase().includes(q) || command.status.toLowerCase().includes(q);
}

export function taskBoardLabel(task: { status: string; done: boolean; executionError: string | null }): string {
  if (task.done || task.status === 'done') return 'Done';
  if (task.executionError?.trim()) return 'Error';
  if (task.status === 'review') return 'Review';
  if (task.status === 'doing') return 'In progress';
  return 'Open';
}

export function formatWhen(iso: string, now = Date.now()): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return 'Unknown time';
  const delta = now - time;
  if (delta < 0 || delta >= 24 * 60 * 60 * 1000) return new Date(time).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const minutes = Math.floor(delta / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

export function runtimeUsage(step: unknown): { inputTokens: number | null; outputTokens: number | null; cost: null } | null {
  if (!step || typeof step !== 'object') return null;
  const usage = (step as { usage?: unknown }).usage;
  if (!usage || typeof usage !== 'object') return null;
  const record = usage as { inputTokens?: unknown; outputTokens?: unknown };
  const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  return { inputTokens: num(record.inputTokens), outputTokens: num(record.outputTokens), cost: null };
}
