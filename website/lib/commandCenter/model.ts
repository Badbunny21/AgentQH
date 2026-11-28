/** Layout, scope, and honesty rules for the development workspace prototype. */

export type Perspective = 'map' | 'operations' | 'intelligence';
export type Connection = 'connected' | 'expired' | 'offline';

/** Same words as the command protocol labels in website/lib/ops.ts. */
export const ASSIGNMENT_STATUS_LABEL = {
  pending: 'Waiting for agent',
  claimed: 'Agent received it',
  acknowledged: 'Agent accepted',
  in_progress: 'Working',
  done: 'Done',
  failed: 'Failed',
  needs_review: 'Needs your review',
  cancelled: 'Stopped in Agent HQ',
} as const;

export type CommandStatus = keyof typeof ASSIGNMENT_STATUS_LABEL;
const OPEN_ASSIGNMENT_STATUSES = ['pending', 'claimed', 'acknowledged', 'in_progress'] as const;
export type OpsLens = 'log' | 'active' | 'completed' | 'failed' | 'offline' | 'review' | 'handoffs' | 'health';
export type MeasureId =
  | 'operating-cost'
  | 'cost-per-agent'
  | 'cost-per-assignment'
  | 'department-spend'
  | 'completion'
  | 'reliability'
  | 'review'
  | 'value';
export type InspectorPreview = 'ready' | 'loading' | 'error';
export type CommandMode = 'agent' | 'objective';

export interface SampleOrganization {
  id: string;
  name: string;
}

export interface SampleWorkspace {
  id: string;
  organizationId: string;
  name: string;
}

export interface SampleDepartment {
  id: string;
  workspaceId: string;
  name: string;
  order: number;
  supervisorId: string | null;
}

export interface SampleHuman {
  id: string;
  name: string;
  title: string;
}

export interface SampleAgent {
  id: string;
  name: string;
  specialization: string;
  departmentId: string;
  runtime: string;
  connection: Connection;
  gradKey: string;
  permissions: string[] | null;
  operatingCost: null;
}

export interface SampleAssignment {
  id: string;
  agentId: string;
  title: string;
  status: CommandStatus;
  at: string;
  result: string | null;
  error: string | null;
  simulated: boolean;
}

export interface SampleEvent {
  id: string;
  order: number;
  at: string;
  agentId: string;
  kind: 'accepted' | 'working' | 'completed' | 'failed' | 'review' | 'handoff' | 'heartbeat' | 'queued';
  message: string;
  assignmentId: string | null;
  handoffId: string | null;
  simulated: boolean;
}

export interface SampleHandoff {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  assignmentId: string;
  summary: string;
  sample: true;
}

export interface SampleRelationship {
  id: string;
  kind: 'supervises' | 'handoff';
  fromId: string;
  toId: string;
  label: string;
  sample: true;
  handoffId: string | null;
}

export interface SampleCatalog {
  organizations: readonly SampleOrganization[];
  workspaces: readonly SampleWorkspace[];
  departments: readonly SampleDepartment[];
  humans: readonly SampleHuman[];
  agents: readonly SampleAgent[];
  assignments: readonly SampleAssignment[];
  events: readonly SampleEvent[];
  handoffs: readonly SampleHandoff[];
  relationships: readonly SampleRelationship[];
}

export const LAYOUT = {
  nodeW: 214,
  nodeH: 136,
  gapX: 16,
  gapY: 14,
  padX: 20,
  header: 102,
  padBottom: 28,
  clusterW: 328,
  clusterH: 196,
  columns: 2,
  origin: 72,
  frameGap: 148,
  supervisorX: 20,
  supervisorY: 46,
  supervisorW: 236,
  supervisorH: 40,
};

export interface CenterState {
  organizationId: string;
  workspaceId: string;
  departmentId: string;
  perspective: Perspective;
  listMode: boolean;
  query: string;
  agentId: string | null;
  humanId: string | null;
  handoffId: string | null;
  inspectorPreview: InspectorPreview;
  expandedDepartmentIds: string[];
  opsLens: OpsLens;
  measureId: MeasureId;
  commandMode: CommandMode;
  localAssignments: SampleAssignment[];
  localEvents: SampleEvent[];
}

export type CenterAction =
  | { type: 'perspective'; perspective: Perspective }
  | { type: 'organization'; organizationId: string }
  | { type: 'workspace'; workspaceId: string }
  | { type: 'department'; departmentId: string }
  | { type: 'query'; query: string }
  | { type: 'listMode'; listMode: boolean }
  | { type: 'selectAgent'; agentId: string }
  | { type: 'selectHuman'; humanId: string }
  | { type: 'selectHandoff'; handoffId: string }
  | { type: 'clearSelection' }
  | { type: 'inspectorPreview'; inspectorPreview: InspectorPreview }
  | { type: 'expandDepartment'; departmentId: string }
  | { type: 'collapseDepartment'; departmentId: string }
  | { type: 'opsLens'; opsLens: OpsLens }
  | { type: 'measure'; measureId: MeasureId }
  | { type: 'commandMode'; commandMode: CommandMode }
  | { type: 'queueAssignment'; id: string; agentId: string; title: string; agentName: string };

export const initialCenterState: CenterState = {
  organizationId: 'northwind',
  workspaceId: 'all',
  departmentId: 'all',
  perspective: 'map',
  listMode: false,
  query: '',
  agentId: null,
  humanId: null,
  handoffId: null,
  inspectorPreview: 'ready',
  expandedDepartmentIds: [],
  opsLens: 'log',
  measureId: 'operating-cost',
  commandMode: 'agent',
  localAssignments: [],
  localEvents: [],
};

const OPEN = new Set<string>(OPEN_ASSIGNMENT_STATUSES);

export function connectionLabel(connection: Connection): string {
  if (connection === 'connected') return 'Connected';
  if (connection === 'expired') return 'Heartbeat expired';
  return 'No heartbeat';
}

export function statusLabel(status: string): string {
  return ASSIGNMENT_STATUS_LABEL[status as CommandStatus] ?? status;
}

export function mergeCatalog(
  catalog: SampleCatalog,
  localAssignments: readonly SampleAssignment[],
  localEvents: readonly SampleEvent[],
): SampleCatalog {
  return {
    ...catalog,
    assignments: [...catalog.assignments, ...localAssignments],
    events: [...catalog.events, ...localEvents],
  };
}

export interface FloorScope {
  organization: SampleOrganization | null;
  workspaces: SampleWorkspace[];
  departments: SampleDepartment[];
  agents: SampleAgent[];
  humans: SampleHuman[];
  assignments: SampleAssignment[];
  events: SampleEvent[];
  handoffs: SampleHandoff[];
  relationships: SampleRelationship[];
}

export function floorScope(catalog: SampleCatalog, state: Pick<CenterState, 'organizationId' | 'workspaceId' | 'departmentId'>): FloorScope {
  const organization = catalog.organizations.find(item => item.id === state.organizationId) ?? null;
  const workspaces = catalog.workspaces.filter(item => item.organizationId === state.organizationId && (state.workspaceId === 'all' || item.id === state.workspaceId));
  const workspaceIds = new Set(workspaces.map(item => item.id));
  const departments = catalog.departments
    .filter(item => workspaceIds.has(item.workspaceId) && (state.departmentId === 'all' || item.id === state.departmentId))
    .sort((a, b) => a.order - b.order);
  const departmentIds = new Set(departments.map(item => item.id));
  const agents = catalog.agents.filter(item => departmentIds.has(item.departmentId));
  const agentIds = new Set(agents.map(item => item.id));
  const humanIds = new Set(departments.map(item => item.supervisorId).filter((id): id is string => Boolean(id)));
  for (const relationship of catalog.relationships) {
    if (relationship.kind === 'supervises' && agentIds.has(relationship.toId)) humanIds.add(relationship.fromId);
  }
  return {
    organization,
    workspaces,
    departments,
    agents,
    humans: catalog.humans.filter(item => humanIds.has(item.id)),
    assignments: catalog.assignments.filter(item => agentIds.has(item.agentId)),
    events: catalog.events.filter(item => agentIds.has(item.agentId)).sort((a, b) => b.order - a.order),
    handoffs: catalog.handoffs.filter(item => agentIds.has(item.fromAgentId) && agentIds.has(item.toAgentId)),
    relationships: catalog.relationships.filter(item => {
      if (!item.sample) return false;
      if (item.kind === 'handoff') return agentIds.has(item.fromId) && agentIds.has(item.toId);
      return agentIds.has(item.toId);
    }),
  };
}

export function agentInScope(catalog: SampleCatalog, agentId: string | null, state: Pick<CenterState, 'organizationId' | 'workspaceId' | 'departmentId'>): boolean {
  if (!agentId) return false;
  return floorScope(catalog, state).agents.some(agent => agent.id === agentId);
}

function clearSelection(state: CenterState, catalog: SampleCatalog): CenterState {
  const next = { ...state, inspectorPreview: 'ready' as const };
  if (next.agentId && !agentInScope(catalog, next.agentId, next)) next.agentId = null;
  if (next.humanId && !floorScope(catalog, next).humans.some(human => human.id === next.humanId)) next.humanId = null;
  if (next.handoffId && !floorScope(catalog, next).handoffs.some(handoff => handoff.id === next.handoffId)) next.handoffId = null;
  if (!next.agentId && !next.humanId) next.handoffId = null;
  return next;
}

export function reduceCenter(state: CenterState, action: CenterAction, catalog: SampleCatalog): CenterState {
  switch (action.type) {
    case 'perspective':
      return { ...state, perspective: action.perspective };
    case 'organization':
      return clearSelection({ ...state, organizationId: action.organizationId, workspaceId: 'all', departmentId: 'all' }, catalog);
    case 'workspace':
      return clearSelection({ ...state, workspaceId: action.workspaceId, departmentId: 'all' }, catalog);
    case 'department':
      return clearSelection({ ...state, departmentId: action.departmentId }, catalog);
    case 'query':
      return { ...state, query: action.query };
    case 'listMode':
      return { ...state, listMode: action.listMode };
    case 'selectAgent':
      return { ...state, agentId: action.agentId, humanId: null, handoffId: null, inspectorPreview: 'ready' };
    case 'selectHuman':
      return { ...state, humanId: action.humanId, agentId: null, handoffId: null, inspectorPreview: 'ready' };
    case 'selectHandoff': {
      const handoff = catalog.handoffs.find(item => item.id === action.handoffId);
      return {
        ...state,
        handoffId: action.handoffId,
        agentId: handoff?.toAgentId ?? state.agentId,
        humanId: null,
        inspectorPreview: 'ready',
      };
    }
    case 'clearSelection':
      return { ...state, agentId: null, humanId: null, handoffId: null, inspectorPreview: 'ready' };
    case 'inspectorPreview':
      return { ...state, inspectorPreview: action.inspectorPreview };
    case 'expandDepartment':
      return state.expandedDepartmentIds.includes(action.departmentId)
        ? state
        : { ...state, expandedDepartmentIds: [...state.expandedDepartmentIds, action.departmentId] };
    case 'collapseDepartment':
      return { ...state, expandedDepartmentIds: state.expandedDepartmentIds.filter(id => id !== action.departmentId) };
    case 'opsLens':
      return { ...state, opsLens: action.opsLens };
    case 'measure':
      return { ...state, measureId: action.measureId };
    case 'commandMode':
      return { ...state, commandMode: action.commandMode };
    case 'queueAssignment': {
      const title = action.title.trim();
      if (!title) return state;
      const assignment: SampleAssignment = {
        id: action.id,
        agentId: action.agentId,
        title,
        status: 'pending',
        at: 'Preview',
        result: null,
        error: null,
        simulated: true,
      };
      const event: SampleEvent = {
        id: `event-${action.id}`,
        order: 10_000 + state.localEvents.length,
        at: 'Preview',
        agentId: action.agentId,
        kind: 'queued',
        message: `Queued for ${action.agentName} in this preview. Not sent to a runtime.`,
        assignmentId: action.id,
        handoffId: null,
        simulated: true,
      };
      return {
        ...state,
        agentId: action.agentId,
        humanId: null,
        handoffId: null,
        inspectorPreview: 'ready',
        localAssignments: [...state.localAssignments, assignment],
        localEvents: [...state.localEvents, event],
      };
    }
    default:
      return state;
  }
}

export function assignmentsFor(assignments: readonly SampleAssignment[], agentId: string): SampleAssignment[] {
  return assignments.filter(item => item.agentId === agentId);
}

export function activeAssignment(assignments: readonly SampleAssignment[]): SampleAssignment | null {
  const rank: Record<string, number> = {
    in_progress: 0,
    acknowledged: 1,
    claimed: 2,
    pending: 3,
    needs_review: 4,
    failed: 5,
  };
  const open = assignments.filter(item => item.status !== 'done' && item.status !== 'cancelled');
  open.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  return open[0] ?? null;
}

export function attentionReason(_agent: SampleAgent, assignments: readonly SampleAssignment[]): string | null {
  const own = assignmentsFor(assignments, _agent.id);
  if (own.some(item => item.status === 'needs_review')) return 'Needs your review';
  if (own.some(item => item.status === 'failed')) return 'Failed assignment';
  return null;
}

export interface Supervision {
  human: SampleHuman | null;
  perAgent: boolean;
}

export function supervisionFor(agent: SampleAgent, scope: FloorScope): Supervision {
  const record = scope.relationships.find(item => item.kind === 'supervises' && item.toId === agent.id && item.sample);
  if (record) {
    return { human: scope.humans.find(item => item.id === record.fromId) ?? null, perAgent: true };
  }
  const department = scope.departments.find(item => item.id === agent.departmentId);
  const human = department?.supervisorId ? scope.humans.find(item => item.id === department.supervisorId) ?? null : null;
  return { human, perAgent: false };
}

export function agentMatches(agent: SampleAgent, query: string, assignmentTitle: string, departmentName: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [agent.name, agent.specialization, agent.runtime, assignmentTitle, departmentName, connectionLabel(agent.connection)]
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

export function gridColumns(count: number): number {
  if (count <= 1) return 1;
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

export function departmentCollapsed(agentCount: number, _scale: number, expanded: boolean): boolean {
  if (expanded) return false;
  return agentCount >= 10;
}

export function frameSize(count: number, collapsed: boolean): { w: number; h: number } {
  if (collapsed) return { w: LAYOUT.clusterW, h: LAYOUT.clusterH };
  const cols = gridColumns(Math.max(1, count));
  const rows = Math.max(1, Math.ceil(Math.max(1, count) / cols));
  return {
    w: LAYOUT.padX * 2 + cols * LAYOUT.nodeW + (cols - 1) * LAYOUT.gapX,
    h: LAYOUT.header + rows * LAYOUT.nodeH + (rows - 1) * LAYOUT.gapY + LAYOUT.padBottom,
  };
}

export interface FrameLayout {
  department: SampleDepartment;
  workspaceName: string;
  agents: SampleAgent[];
  supervisor: SampleHuman | null;
  collapsed: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function layoutFloor(input: {
  scope: FloorScope;
  scale: number;
  expandedDepartmentIds: readonly string[];
  forceOpenDepartmentIds: readonly string[];
}): FrameLayout[] {
  const sized = input.scope.departments.map(department => {
    const agents = input.scope.agents.filter(agent => agent.departmentId === department.id);
    const collapsed = input.forceOpenDepartmentIds.includes(department.id)
      ? false
      : departmentCollapsed(agents.length, input.scale, input.expandedDepartmentIds.includes(department.id));
    const size = agents.length === 0 ? { w: LAYOUT.clusterW, h: 148 } : frameSize(agents.length, collapsed);
    const workspaceName = input.scope.workspaces.find(item => item.id === department.workspaceId)?.name ?? 'Workspace';
    const supervisor = department.supervisorId ? input.scope.humans.find(item => item.id === department.supervisorId) ?? null : null;
    return { department, workspaceName, agents, supervisor, collapsed, ...size };
  });
  const rows: (typeof sized)[] = [];
  for (let index = 0; index < sized.length; index += LAYOUT.columns) rows.push(sized.slice(index, index + LAYOUT.columns));
  let y = LAYOUT.origin;
  const placed: FrameLayout[] = [];
  for (const row of rows) {
    let x = LAYOUT.origin;
    const rowHeight = Math.max(...row.map(item => item.h));
    for (const item of row) {
      placed.push({ ...item, x, y });
      x += item.w + LAYOUT.frameGap;
    }
    y += rowHeight + LAYOUT.frameGap;
  }
  return placed;
}

export function agentOrigin(index: number, count: number): { x: number; y: number } {
  const cols = gridColumns(count);
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: LAYOUT.padX + col * (LAYOUT.nodeW + LAYOUT.gapX),
    y: LAYOUT.header + row * (LAYOUT.nodeH + LAYOUT.gapY),
  };
}

export interface MapEdge {
  id: string;
  kind: 'supervises' | 'handoff';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  detail: string;
  handoffId: string | null;
  labelX: number;
  labelY: number;
}

export function mapEdges(frames: readonly FrameLayout[], scope: FloorScope, catalog: SampleCatalog): MapEdge[] {
  const edges: MapEdge[] = [];
  for (const relationship of scope.relationships) {
    if (!relationship.sample) continue;
    if (relationship.kind === 'supervises') {
      const frame = frames.find(item => item.agents.some(agent => agent.id === relationship.toId));
      if (!frame || frame.collapsed) continue;
      if (relationship.fromId !== frame.department.supervisorId) continue;
      const index = frame.agents.findIndex(agent => agent.id === relationship.toId);
      if (index < 0) continue;
      const origin = agentOrigin(index, frame.agents.length);
      const human = catalog.humans.find(item => item.id === relationship.fromId);
      const agent = frame.agents[index];
      edges.push({
        id: relationship.id,
        kind: 'supervises',
        x1: frame.x + LAYOUT.supervisorX + LAYOUT.supervisorW / 2,
        y1: frame.y + LAYOUT.supervisorY + LAYOUT.supervisorH,
        x2: frame.x + origin.x + LAYOUT.nodeW / 2,
        y2: frame.y + origin.y,
        label: relationship.label,
        detail: `Sample relationship. ${human?.name ?? 'Supervisor'} supervises ${agent.name}.`,
        handoffId: null,
        labelX: frame.x + LAYOUT.supervisorX,
        labelY: frame.y + LAYOUT.supervisorY,
      });
      continue;
    }
    const from = locateAgent(frames, relationship.fromId);
    const to = locateAgent(frames, relationship.toId);
    const fromFrame = frames.find(frame => frame.agents.some(agent => agent.id === relationship.fromId));
    const toFrame = frames.find(frame => frame.agents.some(agent => agent.id === relationship.toId));
    if (!from || !to || !fromFrame || !toFrame) continue;
    const handoff = scope.handoffs.find(item => item.id === relationship.handoffId);
    const label = handoffLabel(fromFrame, toFrame);
    edges.push({
      id: relationship.id,
      kind: 'handoff',
      x1: from.x,
      y1: from.y,
      x2: to.x,
      y2: to.y,
      label: 'Sample handoff',
      detail: handoff?.summary ?? 'Sample handoff.',
      handoffId: relationship.handoffId,
      labelX: label.x,
      labelY: label.y,
    });
  }
  return edges;
}

function handoffLabel(a: FrameLayout, b: FrameLayout): { x: number; y: number } {
  const aRight = a.x + a.w;
  const bRight = b.x + b.w;
  if (aRight <= b.x || bRight <= a.x) {
    const left = aRight <= b.x ? a : b;
    const right = left === a ? b : a;
    const top = Math.max(a.y, b.y);
    const bottom = Math.min(a.y + a.h, b.y + b.h);
    return { x: left.x + left.w + (right.x - (left.x + left.w)) / 2, y: top + Math.max(36, bottom - top) * 0.45 };
  }
  const aBottom = a.y + a.h;
  const top = aBottom <= b.y ? a : b;
  const bottom = top === a ? b : a;
  return { x: Math.min(a.x, b.x) + 120, y: top.y + top.h + (bottom.y - (top.y + top.h)) / 2 };
}

function locateAgent(frames: readonly FrameLayout[], agentId: string): { x: number; y: number } | null {
  for (const frame of frames) {
    const index = frame.agents.findIndex(agent => agent.id === agentId);
    if (index < 0) continue;
    if (frame.collapsed) return { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 };
    const origin = agentOrigin(index, frame.agents.length);
    return { x: frame.x + origin.x + LAYOUT.nodeW / 2, y: frame.y + origin.y + 8 };
  }
  return null;
}

export interface ClusterSummary {
  total: number;
  connected: number;
  expired: number;
  offline: number;
  attention: number;
}

export function clusterSummary(agents: readonly SampleAgent[], assignments: readonly SampleAssignment[]): ClusterSummary {
  const summary: ClusterSummary = { total: agents.length, connected: 0, expired: 0, offline: 0, attention: 0 };
  for (const agent of agents) {
    if (agent.connection === 'connected') summary.connected += 1;
    else if (agent.connection === 'expired') summary.expired += 1;
    else summary.offline += 1;
    if (attentionReason(agent, assignments)) summary.attention += 1;
  }
  return summary;
}

export interface Camera {
  x: number;
  y: number;
  scale: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function fitCamera(frames: readonly { x: number; y: number; w: number; h: number }[], viewport: { w: number; h: number }, pad = 64): Camera {
  if (frames.length === 0 || viewport.w < 40 || viewport.h < 40) return { x: 48, y: 48, scale: 1 };
  const minX = Math.min(...frames.map(frame => frame.x));
  const minY = Math.min(...frames.map(frame => frame.y));
  const maxX = Math.max(...frames.map(frame => frame.x + frame.w));
  const maxY = Math.max(...frames.map(frame => frame.y + frame.h));
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const scale = clamp(Math.min((viewport.w - pad * 2) / width, (viewport.h - pad * 2) / height), 0.42, 1.15);
  return {
    scale,
    x: (viewport.w - width * scale) / 2 - minX * scale,
    y: (viewport.h - height * scale) / 2 - minY * scale,
  };
}

export function openingCamera(frames: readonly { x: number; y: number; w: number; h: number }[], viewport: { w: number; h: number }): Camera {
  const fitted = fitCamera(frames, viewport, 48);
  if (fitted.scale >= 0.72 || frames.length === 0) return fitted;
  const minX = Math.min(...frames.map(frame => frame.x));
  const minY = Math.min(...frames.map(frame => frame.y));
  const scale = 0.82;
  return { scale, x: 32 - minX * scale, y: 24 - minY * scale };
}

export function zoomAt(camera: Camera, pointX: number, pointY: number, nextScale: number): Camera {
  const scale = clamp(nextScale, 0.36, 1.55);
  const worldX = (pointX - camera.x) / camera.scale;
  const worldY = (pointY - camera.y) / camera.scale;
  return { scale, x: pointX - worldX * scale, y: pointY - worldY * scale };
}

export function connectedAgents(agents: readonly SampleAgent[]): SampleAgent[] {
  return agents.filter(agent => agent.connection === 'connected');
}

export const OPS_LENSES: { id: OpsLens; label: string; detail: string }[] = [
  { id: 'log', label: 'Sample log', detail: 'Entries written for this demonstration, newest first.' },
  { id: 'active', label: 'Active assignments', detail: 'Queued, received, accepted, or working in the sample.' },
  { id: 'completed', label: 'Completed', detail: 'Sample assignments stored as done.' },
  { id: 'failed', label: 'Failed', detail: 'Sample assignments stored as failed.' },
  { id: 'offline', label: 'Offline agents', detail: 'Sample roster rows with no heartbeat.' },
  { id: 'review', label: 'Needs review', detail: 'Sample assignments waiting for a person.' },
  { id: 'handoffs', label: 'Handoffs', detail: 'Explicit sample transfers. None are inferred.' },
  { id: 'health', label: 'Connection health', detail: 'Read from the sample roster. Not a live probe.' },
];

export function opsCount(lens: OpsLens, scope: FloorScope): number {
  if (lens === 'log') return scope.events.length;
  if (lens === 'active') return scope.assignments.filter(item => OPEN.has(item.status)).length;
  if (lens === 'completed') return scope.assignments.filter(item => item.status === 'done').length;
  if (lens === 'failed') return scope.assignments.filter(item => item.status === 'failed').length;
  if (lens === 'offline') return scope.agents.filter(item => item.connection === 'offline').length;
  if (lens === 'review') return scope.assignments.filter(item => item.status === 'needs_review').length;
  if (lens === 'handoffs') return scope.handoffs.length;
  return scope.agents.length;
}

export interface MeasureView {
  id: MeasureId;
  title: string;
  availability: 'unavailable' | 'sample' | 'empty';
  kicker: string;
  explanation: string;
  figure: string | null;
  rows: { id: string; label: string; meta: string }[];
}

const UNAVAILABLE: Record<'operating-cost' | 'cost-per-agent' | 'cost-per-assignment' | 'department-spend' | 'value', { title: string; explanation: string }> = {
  'operating-cost': {
    title: 'Operating costs',
    explanation: 'No cost telemetry is connected. Agent HQ does not turn usage into a dollar figure, and this preview does not invent one.',
  },
  'cost-per-agent': {
    title: 'Cost per agent',
    explanation: 'No verified spend is stored for any agent. A missing cost is left blank. It is not shown as zero.',
  },
  'cost-per-assignment': {
    title: 'Cost per assignment',
    explanation: 'Assignments in the sample have no price. Cost per assignment stays unrecorded until a source supplies it.',
  },
  'department-spend': {
    title: 'Department spending',
    explanation: 'Departments in the sample are organizational groupings. They do not carry a budget or a spend total.',
  },
  value: {
    title: 'Estimated operational value',
    explanation: 'No value model is configured. Agent HQ will not estimate the value of completed work.',
  },
};

export function readMeasure(id: MeasureId, scope: FloorScope): MeasureView {
  if (id in UNAVAILABLE) {
    const copy = UNAVAILABLE[id as keyof typeof UNAVAILABLE];
    return {
      id,
      title: copy.title,
      availability: 'unavailable',
      kicker: 'Not recorded',
      explanation: copy.explanation,
      figure: null,
      rows: [],
    };
  }
  const rows = scope.assignments.map(item => ({
    id: item.id,
    label: item.title,
    meta: `${statusLabel(item.status)}${item.simulated ? ' · Simulated in this preview' : ' · Sample'}`,
  }));
  if (scope.assignments.length === 0) {
    const titles: Record<string, string> = {
      completion: 'Task completion',
      reliability: 'Reliability',
      review: 'Human review',
    };
    return {
      id,
      title: titles[id] ?? id,
      availability: 'empty',
      kicker: 'Nothing to count',
      explanation: 'This view has no sample assignments, so there is no completion, failure, or review count. An empty scope is not a perfect score.',
      figure: null,
      rows: [],
    };
  }
  const done = scope.assignments.filter(item => item.status === 'done').length;
  const failed = scope.assignments.filter(item => item.status === 'failed').length;
  const review = scope.assignments.filter(item => item.status === 'needs_review').length;
  const total = scope.assignments.length;
  if (id === 'completion') {
    return {
      id,
      title: 'Task completion',
      availability: 'sample',
      kicker: 'Sample count · not production performance',
      explanation: 'Counted from demonstration assignments in the current organization, workspace, and department. This includes preview-only assignments if you queued any. It is not a measured operating rate.',
      figure: done === 0 ? 'No completed assignments in this sample view' : `${done} done · ${total} sample assignments`,
      rows,
    };
  }
  if (id === 'reliability') {
    return {
      id,
      title: 'Reliability',
      availability: 'sample',
      kicker: 'Sample count · not production performance',
      explanation: 'Failures are counted from the demonstration assignment log. Agent HQ does not convert that count into a reliability percentage.',
      figure: failed === 0 ? 'No failures in this sample view' : `${failed} failed · ${total} sample assignments`,
      rows: scope.assignments.filter(item => item.status === 'failed').map(item => ({
        id: item.id,
        label: item.title,
        meta: item.error ? 'Sample error recorded' : 'Failed in the sample',
      })),
    };
  }
  return {
    id,
    title: 'Human review',
    availability: 'sample',
    kicker: 'Sample count · not production performance',
      explanation: 'Review rows are assignments the sample marks as waiting for a person. Heartbeat age is separate and is not added to this count.',
      figure: review === 0 ? 'No review requests in this sample view' : `${review} waiting for a person · ${total} sample assignments`,
    rows: scope.assignments.filter(item => item.status === 'needs_review').map(item => ({
      id: item.id,
      label: item.title,
      meta: 'Needs your review · Sample',
    })),
  };
}

export const MEASURES: MeasureId[] = [
  'operating-cost',
  'cost-per-agent',
  'cost-per-assignment',
  'department-spend',
  'completion',
  'reliability',
  'review',
  'value',
];

export function eventsForAgent(events: readonly SampleEvent[], agentId: string): SampleEvent[] {
  return events.filter(event => event.agentId === agentId);
}

export function createQueueId(now = Date.now()): string {
  return `preview-${now}`;
}
