import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COMMAND_STATUS_LABEL, OPEN_COMMAND_STATUSES } from '../website/lib/ops.ts';
import {
  ASSIGNMENT_STATUS_LABEL,
  connectedAgents,
  departmentCollapsed,
  fitCamera,
  floorScope,
  initialCenterState,
  layoutFloor,
  mapEdges,
  mergeCatalog,
  openingCamera,
  readMeasure,
  reduceCenter,
} from '../website/lib/commandCenter/model.ts';
import { SAMPLE } from '../website/lib/commandCenter/sample.ts';

const northwind = { organizationId: 'northwind', workspaceId: 'all', departmentId: 'all' };

test('preview statuses use the command protocol words', () => {
  assert.deepEqual(ASSIGNMENT_STATUS_LABEL, COMMAND_STATUS_LABEL);
  assert.deepEqual(['pending', 'claimed', 'acknowledged', 'in_progress'], [...OPEN_COMMAND_STATUSES]);
});

test('sample relationships are explicit and costs are unrecorded', () => {
  assert.ok(SAMPLE.relationships.length > 0);
  assert.ok(SAMPLE.relationships.every(item => item.sample === true));
  assert.ok(SAMPLE.agents.every(agent => agent.operatingCost === null));
  assert.equal(SAMPLE.handoffs.length, 1);
  assert.equal(SAMPLE.relationships.filter(item => item.kind === 'handoff').length, 1);
  const monitoring = new Set(SAMPLE.agents.filter(agent => agent.departmentId === 'monitoring').map(agent => agent.id));
  assert.equal(SAMPLE.relationships.filter(item => monitoring.has(item.fromId) || (item.kind === 'handoff' && monitoring.has(item.toId))).length, 0);
  assert.equal(SAMPLE.relationships.some(item => item.toId === 'index'), false);
});

test('switching perspective keeps organization, workspace, department, and agent', () => {
  const selected = { ...initialCenterState, workspaceId: 'finance', departmentId: 'audit', agentId: 'wren', humanId: null };
  const next = reduceCenter(selected, { type: 'perspective', perspective: 'operations' }, SAMPLE);
  assert.equal(next.perspective, 'operations');
  assert.equal(next.organizationId, 'northwind');
  assert.equal(next.workspaceId, 'finance');
  assert.equal(next.departmentId, 'audit');
  assert.equal(next.agentId, 'wren');
  const back = reduceCenter(next, { type: 'perspective', perspective: 'intelligence' }, SAMPLE);
  assert.equal(back.agentId, 'wren');
  assert.equal(back.departmentId, 'audit');
});

test('changing organization drops an agent that is outside the new scope', () => {
  const next = reduceCenter({ ...initialCenterState, agentId: 'ledger' }, { type: 'organization', organizationId: 'harbor' }, SAMPLE);
  assert.equal(next.organizationId, 'harbor');
  assert.equal(next.workspaceId, 'all');
  assert.equal(next.agentId, null);
});

test('a preview assignment is queued in memory and stays unsent', () => {
  const next = reduceCenter(initialCenterState, {
    type: 'queueAssignment',
    id: 'preview-1',
    agentId: 'ledger',
    title: '  Recheck the exception list  ',
    agentName: 'Ledger',
  }, SAMPLE);
  assert.equal(next.localAssignments.length, 1);
  assert.equal(next.localAssignments[0].status, 'pending');
  assert.equal(next.localAssignments[0].simulated, true);
  assert.equal(next.localAssignments[0].title, 'Recheck the exception list');
  assert.equal(next.agentId, 'ledger');
  assert.match(next.localEvents[0].message, /Not sent to a runtime/);
  const scope = floorScope(mergeCatalog(SAMPLE, next.localAssignments, next.localEvents), northwind);
  assert.ok(scope.assignments.some(item => item.id === 'preview-1'));
});

test('business measures do not invent cost, value, or a reliability rate', () => {
  const scope = floorScope(SAMPLE, northwind);
  for (const id of ['operating-cost', 'cost-per-agent', 'cost-per-assignment', 'department-spend', 'value']) {
    const measure = readMeasure(id, scope);
    assert.equal(measure.availability, 'unavailable');
    assert.equal(measure.figure, null);
    assert.match(measure.explanation, /not|No/i);
  }
  const completion = readMeasure('completion', scope);
  assert.equal(completion.availability, 'sample');
  assert.match(completion.figure, /2 done · \d+ sample assignments/);
  assert.match(completion.kicker, /not production performance/);
  const reliability = readMeasure('reliability', scope);
  assert.equal(reliability.figure.includes('%'), false);
  assert.match(reliability.figure, /1 failed/);
});

test('large departments cluster until opened, and smaller departments stay open', () => {
  assert.equal(departmentCollapsed(16, 1, false), true);
  assert.equal(departmentCollapsed(16, 1, true), false);
  assert.equal(departmentCollapsed(4, 0.4, false), false);
  assert.equal(departmentCollapsed(4, 0.4, true), false);
  const scope = floorScope(SAMPLE, northwind);
  const collapsed = layoutFloor({ scope, scale: 1, expandedDepartmentIds: [], forceOpenDepartmentIds: [] });
  const monitoring = collapsed.find(frame => frame.department.id === 'monitoring');
  assert.equal(monitoring.collapsed, true);
  assert.equal(collapsed.find(frame => frame.department.id === 'controllership').collapsed, false);
  const edges = mapEdges(collapsed, scope, SAMPLE);
  assert.equal(edges.some(edge => edge.kind === 'handoff'), true);
  assert.equal(edges.some(edge => edge.detail.includes('Index')), false);
  assert.equal(edges.some(edge => edge.detail.includes('Relay')), false);
});

test('department frames do not overlap', () => {
  const scope = floorScope(SAMPLE, northwind);
  const frames = layoutFloor({ scope, scale: 0.8, expandedDepartmentIds: ['monitoring'], forceOpenDepartmentIds: [] });
  for (let i = 0; i < frames.length; i += 1) {
    for (let j = i + 1; j < frames.length; j += 1) {
      const a = frames[i];
      const b = frames[j];
      const separated = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      assert.equal(separated, true, `${a.department.name} overlaps ${b.department.name}`);
    }
  }
});

test('only a connected agent can be offered for assignment', () => {
  const scope = floorScope(SAMPLE, northwind);
  const connected = connectedAgents(scope.agents);
  assert.ok(connected.every(agent => agent.connection === 'connected'));
  assert.equal(connected.some(agent => agent.id === 'quay' || agent.id === 'sable'), false);
});

test('the opening view stays readable when the floor is larger than the window', () => {
  const camera = openingCamera(
    [{ x: 72, y: 72, w: 900, h: 800 }, { x: 1120, y: 72, w: 900, h: 800 }],
    { w: 740, h: 480 },
  );
  assert.ok(camera.scale >= 0.7);
});

test('the camera fits a frame inside the viewport', () => {
  const camera = fitCamera([{ x: 72, y: 72, w: 400, h: 300 }], { w: 1000, h: 700 }, 64);
  assert.ok(camera.scale > 0.4 && camera.scale <= 1.15);
  const left = camera.x + 72 * camera.scale;
  const right = camera.x + (72 + 400) * camera.scale;
  assert.ok(left >= 32 && right <= 968);
});

test('the prototype route is development-only and does not touch the account backend', () => {
  const page = fs.readFileSync(new URL('../website/app/dev/workspace/page.tsx', import.meta.url), 'utf8');
  assert.match(page, /NODE_ENV === 'production'/);
  assert.match(page, /notFound\(\)/);
  const source = [
    'website/components/command/CommandCenter.tsx',
    'website/components/command/WorkforceMap.tsx',
    'website/components/command/CommandBar.tsx',
    'website/components/command/Inspector.tsx',
    'website/lib/commandCenter/sample.ts',
    'website/lib/commandCenter/model.ts',
  ].map(file => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')).join('\n');
  assert.equal(source.includes('@supabase'), false);
  assert.equal(source.includes('agent-commands-create'), false);
  assert.equal(/\$\d/.test(source), false);
  assert.match(source, /Sample data/);
  assert.match(source, /Not sent to a runtime/);
});
