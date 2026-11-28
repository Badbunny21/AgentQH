/** Sample-only model for the Living Headquarters prototype. Nothing here is written to Supabase. */

export const STATUS_LABEL = {
  pending: 'Waiting for agent',
  claimed: 'Agent received it',
  acknowledged: 'Agent accepted',
  in_progress: 'Working',
  done: 'Done',
  failed: 'Failed',
  needs_review: 'Needs your review',
  cancelled: 'Stopped in Agent HQ',
} as const;

const OPEN_COMMAND_STATUSES = ['pending', 'claimed', 'acknowledged', 'in_progress'] as const;

export type CommandStatus = keyof typeof STATUS_LABEL;
export type SectionId = (typeof NAV)[number]['id'] | 'settings';
export type RosterSize = 'empty' | 'one' | 'five' | 'cast' | 'fifty' | 'hundreds';
export type Connection = 'connected' | 'expired' | 'offline' | 'unverified';
export type StageState = 'ready' | 'loading' | 'error' | 'offline';
export type ConnectionFilter = 'all' | 'connected' | 'attention';
export type ActivityCategory = 'all' | 'execution' | 'heartbeat' | 'review' | 'mobile';
export type EconomicsFocus = 'operating' | 'per-agent' | 'per-assignment' | 'usage' | 'volume' | 'reliability' | 'allocation';
export type HeartbeatCheck = 'idle' | 'none' | 'preview';
export type EventKind = 'accepted' | 'working' | 'completed' | 'failed' | 'review' | 'heartbeat' | 'queued' | 'handoff' | 'record';
export type EventSource = 'runtime' | 'mobile';
export type Density = 'solo' | 'spread' | 'compact' | 'micro';

export const NAV = [
  { id: 'headquarters', label: 'Headquarters' },
  { id: 'workforce', label: 'Workforce' },
  { id: 'missions', label: 'Missions' },
  { id: 'activity', label: 'Activity' },
  { id: 'needs', label: 'Needs You' },
  { id: 'economics', label: 'Economics' },
  { id: 'connections', label: 'Connections' },
] as const;

export const SAMPLE_ORG = 'Northwind & Co';
export const SAMPLE_CLOCK = '09:43';

export const WORKSPACES = [
  { id: 'finance', name: 'Finance' },
  { id: 'research', name: 'Research' },
  { id: 'operations', name: 'Operations' },
] as const;

export interface Workspace {
  id: string;
  name: string;
}

export interface Agent {
  id: string;
  name: string;
  specialization: string;
  runtime: string;
  connection: Connection;
  lastHeartbeat: string | null;
  heartbeatDetail: string;
  gradKey: string;
  workspaceId: string;
  layoutStudy: boolean;
  connectorNote: string;
  sample: true;
}

export interface Mission {
  id: string;
  title: string;
  objective: string;
  workspaceId: string;
  sample: true;
}

export interface Assignment {
  id: string;
  missionId: string;
  agentId: string;
  title: string;
  status: CommandStatus;
  at: string;
  atSort: number;
  result: string | null;
  error: string | null;
  source: 'runtime';
  sample: true;
}

export interface TimelineEvent {
  id: string;
  at: string;
  atSort: number;
  agentId: string;
  kind: EventKind;
  source: EventSource;
  message: string;
  assignmentId: string | null;
  sample: true;
}

export interface Handoff {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  assignmentId: string;
  summary: string;
  sample: true;
}

export interface Catalog {
  workspaces: readonly Workspace[];
  agents: readonly Agent[];
  missions: readonly Mission[];
  assignments: readonly Assignment[];
  events: readonly TimelineEvent[];
  handoffs: readonly Handoff[];
}

export interface Incident {
  id: string;
  kind: 'failed' | 'offline' | 'expired' | 'review' | 'unverified';
  agentId: string;
  assignmentId: string | null;
  missionId: string | null;
  title: string;
  detail: string;
}

export interface LivingState {
  section: SectionId;
  roster: RosterSize;
  stage: StageState;
  workspaceId: string;
  query: string;
  connection: ConnectionFilter;
  listMode: boolean;
  railExpanded: boolean;
  agentId: string | null;
  missionId: string | null;
  activityAgent: string;
  activityWorkspace: string;
  activityAssignment: string;
  activityCategory: ActivityCategory;
  economicsFocus: EconomicsFocus;
  connectStep: number;
  connectName: string;
  connectSpecialization: string;
  heartbeat: HeartbeatCheck;
  localAgents: Agent[];
  localMissions: Mission[];
  localAssignments: Assignment[];
  localEvents: TimelineEvent[];
  stoppedIds: string[];
}

export type LivingAction =
  | { type: 'section'; section: SectionId }
  | { type: 'roster'; roster: RosterSize }
  | { type: 'stage'; stage: StageState }
  | { type: 'workspace'; workspaceId: string }
  | { type: 'query'; query: string }
  | { type: 'connection'; connection: ConnectionFilter }
  | { type: 'listMode'; listMode: boolean }
  | { type: 'rail'; railExpanded: boolean }
  | { type: 'selectAgent'; agentId: string }
  | { type: 'selectMission'; missionId: string }
  | { type: 'clearSelection' }
  | { type: 'activityAgent'; activityAgent: string }
  | { type: 'activityWorkspace'; activityWorkspace: string }
  | { type: 'activityAssignment'; activityAssignment: string }
  | { type: 'activityCategory'; activityCategory: ActivityCategory }
  | { type: 'economics'; economicsFocus: EconomicsFocus }
  | { type: 'connectStep'; connectStep: number }
  | { type: 'connectDraft'; connectName: string; connectSpecialization: string }
  | { type: 'checkHeartbeat' }
  | { type: 'previewConfirm' }
  | { type: 'addDraft' }
  | { type: 'queue'; id: string; agentId: string; agentName: string; title: string }
  | { type: 'stop'; id: string; status: CommandStatus; agentId: string; agentName: string; title: string };

export const initialLivingState: LivingState = {
  section: 'headquarters',
  roster: 'cast',
  stage: 'ready',
  workspaceId: 'all',
  query: '',
  connection: 'all',
  listMode: false,
  railExpanded: false,
  agentId: null,
  missionId: null,
  activityAgent: 'all',
  activityWorkspace: 'all',
  activityAssignment: 'all',
  activityCategory: 'all',
  economicsFocus: 'operating',
  connectStep: 1,
  connectName: '',
  connectSpecialization: '',
  heartbeat: 'idle',
  localAgents: [],
  localMissions: [],
  localAssignments: [],
  localEvents: [],
  stoppedIds: [],
};

const OPEN = new Set<string>(OPEN_COMMAND_STATUSES);
const TERMINAL = new Set<CommandStatus>(['done', 'failed', 'cancelled']);
const GRADS = ['ab', 'bc', 'ca', 'aa', 'bb', 'cc'];

/** Illustrative dollars. Never copied onto an agent as a measured cost. */
export const EXAMPLE_MONTHLY: Record<string, number> = {
  ledger: 42,
  audit: 28,
  atlas: 36,
  nova: 31,
  quay: 22,
  finn: 27,
};

export const EXAMPLE_ASSIGNMENT: Record<string, number> = {
  accrual: 6.5,
  'import-quay': 4,
  'signals-finn': 3.5,
  'index-atlas': 5,
};

export const EXAMPLE_TOKENS = 18400;

export function measuredCost(): null {
  return null;
}

export function isOpenStatus(status: string): boolean {
  return OPEN.has(status);
}

function agentBase(partial: Omit<Agent, 'sample' | 'layoutStudy' | 'connectorNote'> & { layoutStudy?: boolean; connectorNote?: string }): Agent {
  return {
    layoutStudy: false,
    connectorNote: partial.runtime === 'Hermes'
      ? 'The connector polls with a key that Agent HQ stores only as a hash. Hermes stays on the agent machine.'
      : 'No runtime is attached in this sample.',
    ...partial,
    sample: true,
  };
}

const CAST_AGENTS: Agent[] = [
  agentBase({
    id: 'ledger',
    name: 'Ledger',
    specialization: 'Financial analysis',
    runtime: 'Hermes',
    connection: 'connected',
    lastHeartbeat: '09:41',
    heartbeatDetail: 'Last heartbeat 09:41 on the sample clock.',
    gradKey: 'ab',
    workspaceId: 'finance',
  }),
  agentBase({
    id: 'audit',
    name: 'Audit',
    specialization: 'Internal controls',
    runtime: 'Hermes',
    connection: 'expired',
    lastHeartbeat: '08:57',
    heartbeatDetail: 'Last heartbeat 08:57. The sample clock is 09:43, so the beat is outside the 10 minute window.',
    gradKey: 'ca',
    workspaceId: 'finance',
  }),
  agentBase({
    id: 'atlas',
    name: 'Atlas',
    specialization: 'Market intelligence',
    runtime: 'Hermes',
    connection: 'connected',
    lastHeartbeat: '09:39',
    heartbeatDetail: 'Last heartbeat 09:39 on the sample clock.',
    gradKey: 'bc',
    workspaceId: 'research',
  }),
  agentBase({
    id: 'nova',
    name: 'Nova',
    specialization: 'Industry research',
    runtime: 'Hermes',
    connection: 'connected',
    lastHeartbeat: '09:42',
    heartbeatDetail: 'Last heartbeat 09:42 on the sample clock.',
    gradKey: 'cc',
    workspaceId: 'research',
  }),
  agentBase({
    id: 'quay',
    name: 'Quay',
    specialization: 'Business operations',
    runtime: 'Hermes',
    connection: 'offline',
    lastHeartbeat: null,
    heartbeatDetail: 'No heartbeat has been recorded. A saved agent record is not a connection.',
    gradKey: 'aa',
    workspaceId: 'operations',
  }),
  agentBase({
    id: 'finn',
    name: 'Finn',
    specialization: 'System monitoring',
    runtime: 'Hermes',
    connection: 'connected',
    lastHeartbeat: '09:37',
    heartbeatDetail: 'Last heartbeat 09:37 on the sample clock.',
    gradKey: 'bb',
    workspaceId: 'operations',
  }),
];

const CAST_MISSIONS: Mission[] = [
  { id: 'mission-close', title: 'Month-end close', objective: 'Bring the operating accounts to a reviewed close.', workspaceId: 'finance', sample: true },
  { id: 'mission-accrual', title: 'Accrual review', objective: 'A person confirms one accrual before it is filed.', workspaceId: 'finance', sample: true },
  { id: 'mission-market', title: 'Competitor brief', objective: 'Collect market sources and industry notes for a brief.', workspaceId: 'research', sample: true },
  { id: 'mission-index', title: 'Source index', objective: 'File the source index from the last collection.', workspaceId: 'research', sample: true },
  { id: 'mission-import', title: 'Nightly import', objective: 'Bring the overnight operations file in.', workspaceId: 'operations', sample: true },
  { id: 'mission-signals', title: 'Signal watch', objective: 'Watch the morning system signals.', workspaceId: 'operations', sample: true },
];

const CAST_ASSIGNMENTS: Assignment[] = [
  { id: 'close-ledger', missionId: 'mission-close', agentId: 'ledger', title: 'Reconcile the operating accounts', status: 'in_progress', at: '09:05', atSort: 545, result: null, error: null, source: 'runtime', sample: true },
  { id: 'close-audit', missionId: 'mission-close', agentId: 'audit', title: 'Review the control exceptions', status: 'claimed', at: '09:06', atSort: 546, result: null, error: null, source: 'runtime', sample: true },
  { id: 'accrual', missionId: 'mission-accrual', agentId: 'ledger', title: 'Confirm the accrual over the review line', status: 'needs_review', at: '09:30', atSort: 570, result: null, error: null, source: 'runtime', sample: true },
  { id: 'market-atlas', missionId: 'mission-market', agentId: 'atlas', title: 'Collect the market sources', status: 'pending', at: '09:36', atSort: 576, result: null, error: null, source: 'runtime', sample: true },
  { id: 'market-nova', missionId: 'mission-market', agentId: 'nova', title: 'Summarize the industry notes', status: 'in_progress', at: '09:22', atSort: 562, result: null, error: null, source: 'runtime', sample: true },
  { id: 'index-atlas', missionId: 'mission-index', agentId: 'atlas', title: 'File the source index', status: 'done', at: '08:40', atSort: 520, result: 'Source index filed with 18 entries. Written for the sample. Not a runtime result.', error: null, source: 'runtime', sample: true },
  { id: 'import-quay', missionId: 'mission-import', agentId: 'quay', title: 'Run the nightly import', status: 'failed', at: '08:12', atSort: 492, result: null, error: 'The import stopped on an unrecognized row. Sample error. Not from a runtime.', source: 'runtime', sample: true },
  { id: 'signals-finn', missionId: 'mission-signals', agentId: 'finn', title: 'Watch the morning signals', status: 'in_progress', at: '09:14', atSort: 554, result: null, error: null, source: 'runtime', sample: true },
];

const CAST_EVENTS: TimelineEvent[] = [
  { id: 'ev-mobile', at: '07:55', atSort: 475, agentId: 'ledger', kind: 'record', source: 'mobile', message: 'Ledger was renamed in the phone app. This is a mobile activity record, not a runtime report.', assignmentId: null, sample: true },
  { id: 'ev-import', at: '08:12', atSort: 492, agentId: 'quay', kind: 'failed', source: 'runtime', message: 'Quay reported that the nightly import failed.', assignmentId: 'import-quay', sample: true },
  { id: 'ev-index', at: '08:40', atSort: 520, agentId: 'atlas', kind: 'completed', source: 'runtime', message: 'Atlas filed the source index.', assignmentId: 'index-atlas', sample: true },
  { id: 'ev-audit-beat', at: '08:57', atSort: 537, agentId: 'audit', kind: 'heartbeat', source: 'runtime', message: 'Audit last heartbeat is 08:57. On the sample clock that beat is expired.', assignmentId: null, sample: true },
  { id: 'ev-close', at: '09:05', atSort: 545, agentId: 'ledger', kind: 'accepted', source: 'runtime', message: 'Ledger accepted the operating-account reconciliation.', assignmentId: 'close-ledger', sample: true },
  { id: 'ev-handoff', at: '09:06', atSort: 546, agentId: 'audit', kind: 'handoff', source: 'runtime', message: 'Sample handoff. Ledger passed the exception list to Audit. Agent HQ did not schedule the next step.', assignmentId: 'close-audit', sample: true },
  { id: 'ev-finn', at: '09:14', atSort: 554, agentId: 'finn', kind: 'working', source: 'runtime', message: 'Finn is watching the morning signals.', assignmentId: 'signals-finn', sample: true },
  { id: 'ev-nova', at: '09:22', atSort: 562, agentId: 'nova', kind: 'working', source: 'runtime', message: 'Nova is summarizing the industry notes.', assignmentId: 'market-nova', sample: true },
  { id: 'ev-review', at: '09:30', atSort: 570, agentId: 'ledger', kind: 'review', source: 'runtime', message: 'Ledger asked a person to confirm an accrual.', assignmentId: 'accrual', sample: true },
  { id: 'ev-atlas', at: '09:36', atSort: 576, agentId: 'atlas', kind: 'queued', source: 'runtime', message: 'Atlas is waiting to claim the market sources.', assignmentId: 'market-atlas', sample: true },
];

const CAST_HANDOFFS: Handoff[] = [
  {
    id: 'handoff-close',
    fromAgentId: 'ledger',
    toAgentId: 'audit',
    assignmentId: 'close-audit',
    summary: 'Sample handoff. Ledger passed the exception list to Audit. This is not an orchestration engine.',
    sample: true,
  },
];

const CAST: Catalog = {
  workspaces: WORKSPACES,
  agents: CAST_AGENTS,
  missions: CAST_MISSIONS,
  assignments: CAST_ASSIGNMENTS,
  events: CAST_EVENTS,
  handoffs: CAST_HANDOFFS,
};

const LEFT = ['Ash', 'Bay', 'Cove', 'Dale', 'Elm', 'Fern', 'Glen', 'Hart', 'Isle', 'June', 'Kite', 'Lark', 'Moss', 'Nook', 'Oak', 'Pine', 'Reed', 'Slate', 'Tarn', 'Wren', 'York', 'Bram', 'Cairn', 'Dell', 'Echo', 'Flint', 'Gull', 'Haze', 'Ivy', 'Jute', 'Keel', 'Loom'];
const RIGHT = ['line', 'field', 'watch', 'note', 'mark', 'path', 'well', 'gate', 'ford', 'wick', 'barrow', 'haven'];

function layoutName(index: number): string {
  return `${LEFT[index % LEFT.length]}${RIGHT[Math.floor(index / LEFT.length) % RIGHT.length]}`;
}

function layoutAgent(index: number, patch: Partial<Agent> = {}): Agent {
  const id = patch.id ?? `layout-${index}`;
  return agentBase({
    id,
    name: patch.name ?? layoutName(index),
    specialization: 'Layout station',
    runtime: 'No connector in the sample',
    connection: 'connected',
    lastHeartbeat: '09:40',
    heartbeatDetail: 'Layout sample. Placed to test density. No execution history.',
    gradKey: GRADS[index % GRADS.length],
    workspaceId: WORKSPACES[index % WORKSPACES.length].id,
    layoutStudy: true,
    connectorNote: 'Layout sample. No connector and no credential.',
    ...patch,
  });
}

const LAYOUT_SPECIALS: Agent[] = [
  layoutAgent(0, {
    id: 'layout-offline',
    connection: 'offline',
    lastHeartbeat: null,
    heartbeatDetail: 'Layout sample. No heartbeat. Not one of the named agents.',
  }),
  layoutAgent(1, {
    id: 'layout-expired',
    connection: 'expired',
    lastHeartbeat: '08:10',
    heartbeatDetail: 'Layout sample. Heartbeat 08:10 is outside the 10 minute window.',
  }),
  layoutAgent(2, {
    id: 'layout-failed',
    connection: 'connected',
    heartbeatDetail: 'Layout sample. Connected, with one failed assignment and no measured cost.',
  }),
];

const LAYOUT_FAILED: Assignment = {
  id: 'layout-failed-task',
  missionId: 'mission-layout',
  agentId: 'layout-failed',
  title: 'Layout sample check',
  status: 'failed',
  at: '08:20',
  atSort: 500,
  result: null,
  error: 'Sample error for the layout study. Not from a runtime.',
  source: 'runtime',
  sample: true,
};

const LAYOUT_MISSION: Mission = {
  id: 'mission-layout',
  title: 'Layout study',
  objective: 'A single failed assignment so dense rosters still have one inspectable incident.',
  workspaceId: 'operations',
  sample: true,
};

const LAYOUT_EVENT: TimelineEvent = {
  id: 'ev-layout-failed',
  at: '08:20',
  atSort: 500,
  agentId: 'layout-failed',
  kind: 'failed',
  source: 'runtime',
  message: 'Layout sample. This station is not one of the named agents.',
  assignmentId: 'layout-failed-task',
  sample: true,
};

function sliceCatalog(agentIds: readonly string[]): Catalog {
  const allowed = new Set(agentIds);
  const agents = CAST.agents.filter(agent => allowed.has(agent.id));
  const assignments = CAST.assignments.filter(item => allowed.has(item.agentId));
  const missionIds = new Set(assignments.map(item => item.missionId));
  const events = CAST.events.filter(event => allowed.has(event.agentId));
  const handoffs = CAST.handoffs.filter(item => allowed.has(item.fromAgentId) && allowed.has(item.toAgentId));
  return {
    workspaces: WORKSPACES,
    agents,
    missions: CAST.missions.filter(mission => missionIds.has(mission.id)),
    assignments,
    events,
    handoffs,
  };
}

function extendCatalog(total: number): Catalog {
  const extras = total - CAST.agents.length;
  const specials = extras >= 3 ? LAYOUT_SPECIALS : [];
  const fillers = Array.from({ length: Math.max(0, extras - specials.length) }, (_, index) => layoutAgent(index + specials.length));
  const agents = [...CAST.agents, ...specials, ...fillers];
  const withStudy = specials.length > 0;
  return {
    workspaces: WORKSPACES,
    agents,
    missions: withStudy ? [...CAST.missions, LAYOUT_MISSION] : CAST.missions,
    assignments: withStudy ? [...CAST.assignments, LAYOUT_FAILED] : CAST.assignments,
    events: withStudy ? [...CAST.events, LAYOUT_EVENT] : CAST.events,
    handoffs: CAST.handoffs,
  };
}

export function catalogFor(size: RosterSize): Catalog {
  if (size === 'empty') return { workspaces: WORKSPACES, agents: [], missions: [], assignments: [], events: [], handoffs: [] };
  if (size === 'one') return sliceCatalog(['ledger']);
  if (size === 'five') return sliceCatalog(['ledger', 'audit', 'atlas', 'nova', 'quay']);
  if (size === 'cast') return CAST;
  if (size === 'fifty') return extendCatalog(50);
  return extendCatalog(180);
}

export function mergeCatalog(base: Catalog, state: LivingState): Catalog {
  const stopped = new Set(state.stoppedIds);
  const localIds = new Set(state.localAssignments.map(item => item.id));
  const apply = (assignment: Assignment): Assignment => (
    stopped.has(assignment.id) && !TERMINAL.has(assignment.status)
      ? { ...assignment, status: 'cancelled' }
      : assignment
  );
  return {
    workspaces: base.workspaces,
    agents: [...base.agents, ...state.localAgents.filter(agent => !base.agents.some(item => item.id === agent.id))],
    missions: [...base.missions, ...state.localMissions],
    assignments: [
      ...base.assignments.filter(item => !localIds.has(item.id)).map(apply),
      ...state.localAssignments.map(apply),
    ],
    events: [...base.events, ...state.localEvents].sort((a, b) => a.atSort - b.atSort),
    handoffs: base.handoffs.filter(item => {
      const ids = new Set([...base.agents, ...state.localAgents].map(agent => agent.id));
      return ids.has(item.fromAgentId) && ids.has(item.toAgentId);
    }),
  };
}

export function workspaceName(workspaces: readonly Workspace[], id: string): string {
  return workspaces.find(item => item.id === id)?.name ?? 'Workspace';
}

export function passesConnection(agent: Agent, assignments: readonly Assignment[], filter: ConnectionFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'connected') return agent.connection === 'connected';
  const needs = assignments.some(item => item.agentId === agent.id && (item.status === 'failed' || item.status === 'needs_review'));
  return agent.connection !== 'connected' || needs;
}

export function matchesQuery(agent: Agent, assignments: readonly Assignment[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const titles = assignments.filter(item => item.agentId === agent.id).map(item => item.title);
  return [agent.name, agent.specialization, agent.runtime, ...titles].join(' ').toLowerCase().includes(needle);
}

export function visibleAgents(catalog: Catalog, state: Pick<LivingState, 'workspaceId' | 'connection'>): Agent[] {
  return catalog.agents.filter(agent => {
    if (state.workspaceId !== 'all' && agent.workspaceId !== state.workspaceId) return false;
    return passesConnection(agent, catalog.assignments, state.connection);
  });
}

export function assignmentsForAgent(assignments: readonly Assignment[], agentId: string): Assignment[] {
  return assignments.filter(item => item.agentId === agentId).sort((a, b) => b.atSort - a.atSort);
}

export function currentAssignment(assignments: readonly Assignment[], agentId: string): Assignment | null {
  const mine = assignmentsForAgent(assignments, agentId);
  return mine.find(item => isOpenStatus(item.status)) ?? mine[0] ?? null;
}

export function assignmentsForMission(assignments: readonly Assignment[], missionId: string): Assignment[] {
  return assignments.filter(item => item.missionId === missionId).sort((a, b) => a.atSort - b.atSort);
}

export function collaboration(assignments: readonly Assignment[], missionId: string): boolean {
  const ids = new Set(assignments.filter(item => item.missionId === missionId).map(item => item.agentId));
  return ids.size > 1;
}

const STATUS_RANK: Record<CommandStatus, number> = {
  failed: 0,
  needs_review: 1,
  in_progress: 2,
  acknowledged: 3,
  claimed: 4,
  pending: 5,
  done: 6,
  cancelled: 7,
};

export function missionStatus(assignments: readonly Assignment[], missionId: string): CommandStatus | null {
  const mine = assignments.filter(item => item.missionId === missionId);
  if (mine.length === 0) return null;
  return [...mine].sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])[0].status;
}

export function activeMissions(catalog: Catalog): Mission[] {
  return catalog.missions.filter(mission => (
    catalog.assignments.some(item => item.missionId === mission.id && isOpenStatus(item.status))
  ));
}

export function listIncidents(catalog: Catalog): Incident[] {
  const incidents: Incident[] = [];
  for (const assignment of catalog.assignments) {
    if (assignment.status !== 'failed') continue;
    incidents.push({
      id: `failed-${assignment.id}`,
      kind: 'failed',
      agentId: assignment.agentId,
      assignmentId: assignment.id,
      missionId: assignment.missionId,
      title: assignment.title,
      detail: assignment.error ?? 'The assignment failed. No error text was recorded.',
    });
  }
  for (const agent of catalog.agents) {
    if (agent.connection === 'offline') {
      incidents.push({
        id: `offline-${agent.id}`,
        kind: 'offline',
        agentId: agent.id,
        assignmentId: null,
        missionId: null,
        title: `${agent.name} has no heartbeat`,
        detail: agent.heartbeatDetail,
      });
    } else if (agent.connection === 'expired') {
      incidents.push({
        id: `expired-${agent.id}`,
        kind: 'expired',
        agentId: agent.id,
        assignmentId: null,
        missionId: null,
        title: `${agent.name} heartbeat expired`,
        detail: agent.heartbeatDetail,
      });
    } else if (agent.connection === 'unverified') {
      incidents.push({
        id: `unverified-${agent.id}`,
        kind: 'unverified',
        agentId: agent.id,
        assignmentId: null,
        missionId: null,
        title: `${agent.name} is not verified`,
        detail: agent.heartbeatDetail,
      });
    }
  }
  for (const assignment of catalog.assignments) {
    if (assignment.status !== 'needs_review') continue;
    incidents.push({
      id: `review-${assignment.id}`,
      kind: 'review',
      agentId: assignment.agentId,
      assignmentId: assignment.id,
      missionId: assignment.missionId,
      title: assignment.title,
      detail: 'A review was requested. Agent HQ records it. It does not enforce an approval.',
    });
  }
  return incidents;
}

export function filteredEvents(catalog: Catalog, state: Pick<LivingState, 'activityAgent' | 'activityWorkspace' | 'activityAssignment' | 'activityCategory'>): TimelineEvent[] {
  const agents = new Map(catalog.agents.map(agent => [agent.id, agent]));
  return catalog.events.filter(event => {
    if (state.activityAgent !== 'all' && event.agentId !== state.activityAgent) return false;
    const agent = agents.get(event.agentId);
    if (state.activityWorkspace !== 'all' && agent?.workspaceId !== state.activityWorkspace) return false;
    if (state.activityAssignment !== 'all' && event.assignmentId !== state.activityAssignment) return false;
    if (state.activityCategory === 'mobile') return event.source === 'mobile';
    if (state.activityCategory === 'heartbeat') return event.kind === 'heartbeat';
    if (state.activityCategory === 'review') return event.kind === 'review';
    if (state.activityCategory === 'execution') return event.source === 'runtime' && event.kind !== 'heartbeat';
    return true;
  }).sort((a, b) => b.atSort - a.atSort);
}

export function exampleMonthly(agents: readonly Agent[]): { agentId: string; name: string; usd: number }[] {
  return agents.flatMap(agent => {
    const usd = EXAMPLE_MONTHLY[agent.id];
    return usd == null ? [] : [{ agentId: agent.id, name: agent.name, usd }];
  });
}

export function sumExamples(rows: readonly { usd: number }[]): number | null {
  if (rows.length === 0) return null;
  return rows.reduce((sum, row) => sum + row.usd, 0);
}

export function exampleAllocation(catalog: Catalog): { workspaceId: string; name: string; usd: number | null }[] {
  return catalog.workspaces.map(workspace => {
    const rows = exampleMonthly(catalog.agents.filter(agent => agent.workspaceId === workspace.id));
    return { workspaceId: workspace.id, name: workspace.name, usd: sumExamples(rows) };
  });
}

export function sampleVolume(assignments: readonly Assignment[]): { done: number; failed: number; total: number } {
  return {
    done: assignments.filter(item => item.status === 'done').length,
    failed: assignments.filter(item => item.status === 'failed').length,
    total: assignments.length,
  };
}

export interface StationBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Placement {
  density: Density;
  stations: StationBox[];
  labels: { id: string; name: string; x: number; y: number; count: number }[];
  world: { w: number; h: number };
  mark: number;
}

function densityFor(count: number): Density {
  if (count <= 1) return 'solo';
  if (count <= 12) return 'spread';
  if (count <= 80) return 'compact';
  return 'micro';
}

function columnCount(count: number, density: Density): number {
  if (density === 'solo') return 1;
  if (density === 'spread') return Math.min(count, 3);
  if (density === 'compact') return Math.min(8, Math.max(2, Math.round(Math.sqrt(count * 1.4))));
  return Math.min(12, Math.max(4, Math.round(Math.sqrt(count * 1.6))));
}

const METRICS: Record<Density, { w: number; h: number; gx: number; gy: number; mark: number }> = {
  solo: { w: 260, h: 228, gx: 0, gy: 0, mark: 52 },
  spread: { w: 232, h: 196, gx: 22, gy: 18, mark: 44 },
  compact: { w: 156, h: 128, gx: 14, gy: 12, mark: 32 },
  micro: { w: 96, h: 92, gx: 8, gy: 8, mark: 28 },
};

export function placeAgents(agents: readonly Agent[], workspaces: readonly Workspace[]): Placement {
  const density = densityFor(agents.length);
  const metrics = METRICS[density];
  if (agents.length === 0) {
    return { density, stations: [], labels: [], world: { w: 640, h: 480 }, mark: metrics.mark };
  }
  if (agents.length === 1) {
    const agent = agents[0];
    const workspace = workspaces.find(item => item.id === agent.workspaceId);
    return {
      density: 'solo',
      stations: [{ id: agent.id, x: 72, y: 96, w: metrics.w, h: metrics.h }],
      labels: [{ id: agent.workspaceId, name: workspace?.name ?? 'Workspace', x: 72, y: 52, count: 1 }],
      world: { w: 72 + metrics.w + 120, h: 96 + metrics.h + 120 },
      mark: metrics.mark,
    };
  }
  const groups = workspaces
    .map(workspace => ({ workspace, members: agents.filter(agent => agent.workspaceId === workspace.id) }))
    .filter(group => group.members.length > 0);
  const loose = agents.filter(agent => !workspaces.some(workspace => workspace.id === agent.workspaceId));
  if (loose.length > 0) {
    groups.push({ workspace: { id: 'other', name: 'Workspace' }, members: loose });
  }
  const left = 40;
  let y = 28;
  let maxRight = left;
  const stations: StationBox[] = [];
  const labels: Placement['labels'] = [];
  for (const group of groups) {
    labels.push({ id: group.workspace.id, name: group.workspace.name, x: left, y, count: group.members.length });
    y += 28;
    const cols = columnCount(group.members.length, density);
    group.members.forEach((agent, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const x = left + col * (metrics.w + metrics.gx);
      const sy = y + row * (metrics.h + metrics.gy);
      stations.push({ id: agent.id, x, y: sy, w: metrics.w, h: metrics.h });
      maxRight = Math.max(maxRight, x + metrics.w);
    });
    const rows = Math.ceil(group.members.length / cols);
    y += rows * (metrics.h + metrics.gy) + 40;
  }
  return {
    density,
    stations,
    labels,
    world: { w: maxRight + 56, h: y + 16 },
    mark: metrics.mark,
  };
}

export function boxesOverlap(stations: readonly StationBox[]): boolean {
  for (let i = 0; i < stations.length; i += 1) {
    for (let j = i + 1; j < stations.length; j += 1) {
      const a = stations[i];
      const b = stations[j];
      const separated = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      if (!separated) return true;
    }
  }
  return false;
}

export interface Camera {
  x: number;
  y: number;
  scale: number;
}

export function zoomAt(camera: Camera, px: number, py: number, nextScale: number): Camera {
  const scale = Math.min(1.6, Math.max(0.18, nextScale));
  const wx = (px - camera.x) / camera.scale;
  const wy = (py - camera.y) / camera.scale;
  return { scale, x: px - wx * scale, y: py - wy * scale };
}

export function fitCamera(world: { w: number; h: number }, view: { w: number; h: number }): Camera {
  const pad = 48;
  const availW = Math.max(80, view.w - pad);
  const availH = Math.max(80, view.h - pad);
  const scale = Math.min(1.15, Math.max(0.18, Math.min(availW / Math.max(world.w, 1), availH / Math.max(world.h, 1))));
  return {
    scale,
    x: (view.w - world.w * scale) / 2,
    y: (view.h - world.h * scale) / 2,
  };
}

export function handoffAnchors(placement: Placement, handoff: Handoff): { x1: number; y1: number; x2: number; y2: number } | null {
  const from = placement.stations.find(item => item.id === handoff.fromAgentId);
  const to = placement.stations.find(item => item.id === handoff.toAgentId);
  if (!from || !to) return null;
  const pad = 14;
  const mark = placement.mark;
  return {
    x1: from.x + pad + mark / 2,
    y1: from.y + pad + mark / 2,
    x2: to.x + pad + mark / 2,
    y2: to.y + pad + mark / 2,
  };
}

function draftAgent(state: LivingState): Agent {
  const name = state.connectName.trim();
  return agentBase({
    id: 'draft',
    name,
    specialization: state.connectSpecialization.trim() || 'Unspecified',
    runtime: 'Hermes',
    connection: 'unverified',
    lastHeartbeat: null,
    heartbeatDetail: 'No authenticated heartbeat. Adding this draft did not connect an agent.',
    gradKey: 'ab',
    workspaceId: 'operations',
    layoutStudy: false,
    connectorNote: 'No key was issued. Nothing was written to the account.',
  });
}

export function reduceLiving(state: LivingState, action: LivingAction): LivingState {
  switch (action.type) {
    case 'section':
      return { ...state, section: action.section };
    case 'roster':
      return { ...state, roster: action.roster, agentId: null, missionId: null, workspaceId: 'all' };
    case 'stage':
      return { ...state, stage: action.stage };
    case 'workspace':
      return { ...state, workspaceId: action.workspaceId, agentId: null };
    case 'query':
      return { ...state, query: action.query };
    case 'connection':
      return { ...state, connection: action.connection, agentId: null };
    case 'listMode':
      return { ...state, listMode: action.listMode };
    case 'rail':
      return { ...state, railExpanded: action.railExpanded };
    case 'selectAgent':
      return { ...state, agentId: action.agentId };
    case 'selectMission':
      return { ...state, section: 'missions', missionId: action.missionId };
    case 'clearSelection':
      return { ...state, agentId: null };
    case 'activityAgent':
      return { ...state, activityAgent: action.activityAgent };
    case 'activityWorkspace':
      return { ...state, activityWorkspace: action.activityWorkspace };
    case 'activityAssignment':
      return { ...state, activityAssignment: action.activityAssignment };
    case 'activityCategory':
      return { ...state, activityCategory: action.activityCategory };
    case 'economics':
      return { ...state, economicsFocus: action.economicsFocus };
    case 'connectStep':
      return { ...state, connectStep: Math.min(8, Math.max(1, action.connectStep)), section: 'connections' };
    case 'connectDraft':
      return { ...state, connectName: action.connectName, connectSpecialization: action.connectSpecialization };
    case 'checkHeartbeat':
      return { ...state, heartbeat: 'none', connectStep: 6, section: 'connections' };
    case 'previewConfirm':
      return { ...state, heartbeat: 'preview', connectStep: 7, section: 'connections' };
    case 'addDraft': {
      if (!state.connectName.trim()) return state;
      if (state.localAgents.some(agent => agent.id === 'draft')) return { ...state, agentId: 'draft', section: 'headquarters' };
      return { ...state, localAgents: [...state.localAgents, draftAgent(state)], agentId: 'draft', section: 'headquarters' };
    }
    case 'queue': {
      const title = action.title.trim();
      if (!title || !action.agentId) return state;
      const missionId = `mission-${action.id}`;
      const mission: Mission = {
        id: missionId,
        title,
        objective: 'Single-agent assignment created in this prototype.',
        workspaceId: 'operations',
        sample: true,
      };
      const assignment: Assignment = {
        id: action.id,
        missionId,
        agentId: action.agentId,
        title,
        status: 'pending',
        at: 'Now',
        atSort: 10000 + state.localAssignments.length,
        result: null,
        error: null,
        source: 'runtime',
        sample: true,
      };
      const event: TimelineEvent = {
        id: `event-${action.id}`,
        at: 'Now',
        atSort: 10000 + state.localEvents.length,
        agentId: action.agentId,
        kind: 'queued',
        source: 'runtime',
        message: `Queued in this prototype for ${action.agentName}. Not sent to a runtime.`,
        assignmentId: action.id,
        sample: true,
      };
      return {
        ...state,
        agentId: action.agentId,
        missionId,
        localMissions: [...state.localMissions, mission],
        localAssignments: [...state.localAssignments, assignment],
        localEvents: [...state.localEvents, event],
      };
    }
    case 'stop': {
      if (TERMINAL.has(action.status)) return state;
      if (state.stoppedIds.includes(action.id)) return state;
      const event: TimelineEvent = {
        id: `stop-${action.id}`,
        at: 'Now',
        atSort: 11000 + state.localEvents.length,
        agentId: action.agentId,
        kind: 'record',
        source: 'runtime',
        message: `Stopped in Agent HQ: ${action.title}. The runtime has not confirmed it.`,
        assignmentId: action.id,
        sample: true,
      };
      return { ...state, stoppedIds: [...state.stoppedIds, action.id], localEvents: [...state.localEvents, event] };
    }
    default:
      return state;
  }
}

export function money(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

export const INCIDENT_LABEL: Record<Incident['kind'], string> = {
  failed: 'Failed assignment',
  offline: 'Offline',
  expired: 'Heartbeat expired',
  review: 'Review request',
  unverified: 'Not verified',
};

export const EVENT_LABEL: Record<EventKind, string> = {
  accepted: 'Accepted',
  working: 'Working',
  completed: 'Completed',
  failed: 'Failed',
  review: 'Review',
  heartbeat: 'Heartbeat',
  queued: 'Queued',
  handoff: 'Handoff',
  record: 'Record',
};
