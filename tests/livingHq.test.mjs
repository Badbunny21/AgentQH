import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COMMAND_STATUS_LABEL } from '../website/lib/ops.ts';
import {
  EXAMPLE_MONTHLY,
  STATUS_LABEL,
  boxesOverlap,
  catalogFor,
  collaboration,
  exampleMonthly,
  filteredEvents,
  fitCamera,
  handoffAnchors,
  initialLivingState,
  listIncidents,
  measuredCost,
  mergeCatalog,
  placeAgents,
  reduceLiving,
  sampleVolume,
  sumExamples,
  zoomAt,
} from '../website/lib/living/model.ts';

test('living headquarters keeps command words and never invents a measured cost', () => {
  assert.deepEqual(STATUS_LABEL, COMMAND_STATUS_LABEL);
  assert.equal(measuredCost(), null);
  assert.equal(sumExamples([]), null);
  for (const size of ['empty', 'one', 'five', 'cast', 'fifty', 'hundreds']) {
    for (const agent of catalogFor(size).agents) {
      assert.equal(agent.sample, true);
      assert.equal('operatingCost' in agent, false);
      assert.equal('monthlyUsd' in agent, false);
      assert.equal('departmentId' in agent, false);
    }
  }
});

test('roster sizes lay out without overlap and only draw the sample handoff', () => {
  const expected = { empty: 0, one: 1, five: 5, cast: 6, fifty: 50, hundreds: 180 };
  for (const [size, count] of Object.entries(expected)) {
    const catalog = catalogFor(size);
    assert.equal(catalog.agents.length, count, size);
    const placement = placeAgents(catalog.agents, catalog.workspaces);
    assert.equal(placement.stations.length, count, size);
    assert.equal(boxesOverlap(placement.stations), false, size);
    assert.ok(catalog.handoffs.every(item => item.sample === true));
    assert.ok(catalog.handoffs.every(item => item.fromAgentId === 'ledger' && item.toAgentId === 'audit'));
  }
  assert.equal(catalogFor('one').handoffs.length, 0);
  assert.equal(catalogFor('cast').handoffs.length, 1);
  assert.equal(catalogFor('hundreds').handoffs.length, 1);
  const cast = catalogFor('cast');
  assert.deepEqual(cast.agents.map(agent => agent.name), ['Ledger', 'Audit', 'Atlas', 'Nova', 'Quay', 'Finn']);
  assert.equal(collaboration(cast.assignments, 'mission-close'), true);
  assert.equal(collaboration(catalogFor('one').assignments, 'mission-close'), false);
});

test('sample economics stay labeled as examples and empty rosters do not become zero', () => {
  const cast = exampleMonthly(catalogFor('cast').agents);
  assert.equal(sumExamples(cast), Object.values(EXAMPLE_MONTHLY).reduce((sum, value) => sum + value, 0));
  assert.equal(exampleMonthly(catalogFor('empty').agents).length, 0);
  assert.equal(exampleMonthly(catalogFor('hundreds').agents).length, 6);
  const volume = sampleVolume(catalogFor('cast').assignments);
  assert.equal(volume.done, 1);
  assert.equal(volume.failed, 1);
  assert.ok(volume.total > 0);
});

test('a queued assignment stays on the page and a stop is not confirmation', () => {
  const queued = reduceLiving(initialLivingState, {
    type: 'queue',
    id: 'preview-1',
    agentId: 'ledger',
    agentName: 'Ledger',
    title: '  Recheck the accrual  ',
  });
  assert.equal(queued.localAssignments[0].status, 'pending');
  assert.equal(queued.localAssignments[0].sample, true);
  assert.match(queued.localEvents[0].message, /Not sent to a runtime/);
  const catalog = mergeCatalog(catalogFor('cast'), queued);
  assert.equal(catalog.assignments.find(item => item.id === 'preview-1').status, 'pending');

  const stopped = reduceLiving(queued, {
    type: 'stop',
    id: 'preview-1',
    status: 'pending',
    agentId: 'ledger',
    agentName: 'Ledger',
    title: 'Recheck the accrual',
  });
  const after = mergeCatalog(catalogFor('cast'), stopped);
  assert.equal(after.assignments.find(item => item.id === 'preview-1').status, 'cancelled');
  assert.match(stopped.localEvents.at(-1).message, /The runtime has not confirmed it/);
  const done = reduceLiving(initialLivingState, {
    type: 'stop',
    id: 'index-atlas',
    status: 'done',
    agentId: 'atlas',
    agentName: 'Atlas',
    title: 'File the source index',
  });
  assert.equal(done.stoppedIds.length, 0);
});

test('heartbeat preview does not mark an agent connected', () => {
  const checked = reduceLiving(initialLivingState, { type: 'checkHeartbeat' });
  assert.equal(checked.heartbeat, 'none');
  assert.equal(checked.connectStep, 6);
  const picture = reduceLiving({ ...initialLivingState, connectName: 'Quill', connectSpecialization: 'Notes' }, { type: 'previewConfirm' });
  assert.equal(picture.heartbeat, 'preview');
  const drafted = reduceLiving(picture, { type: 'addDraft' });
  assert.equal(drafted.localAgents[0].connection, 'unverified');
  assert.equal(drafted.localAgents[0].lastHeartbeat, null);
  const merged = mergeCatalog(catalogFor('empty'), drafted);
  assert.equal(merged.agents[0].connection, 'unverified');
  assert.equal(listIncidents(merged).some(item => item.kind === 'unverified'), true);
});

test('activity keeps mobile records out of runtime execution', () => {
  const cast = catalogFor('cast');
  const mobile = filteredEvents(cast, { activityAgent: 'all', activityWorkspace: 'all', activityAssignment: 'all', activityCategory: 'mobile' });
  assert.ok(mobile.length > 0);
  assert.ok(mobile.every(event => event.source === 'mobile'));
  const execution = filteredEvents(cast, { activityAgent: 'all', activityWorkspace: 'all', activityAssignment: 'all', activityCategory: 'execution' });
  assert.ok(execution.every(event => event.source === 'runtime' && event.kind !== 'heartbeat'));
  const incidents = listIncidents(cast);
  assert.ok(incidents.some(item => item.kind === 'failed' && item.agentId === 'quay'));
  assert.ok(incidents.some(item => item.kind === 'offline' && item.agentId === 'quay'));
  assert.ok(incidents.some(item => item.kind === 'expired' && item.agentId === 'audit'));
  assert.ok(incidents.some(item => item.kind === 'review'));
});

test('camera zoom keeps the point under the cursor and the handoff anchors the two agents', () => {
  const camera = { x: 20, y: 30, scale: 1 };
  const next = zoomAt(camera, 100, 80, 2);
  const beforeX = (100 - camera.x) / camera.scale;
  const beforeY = (80 - camera.y) / camera.scale;
  assert.equal((100 - next.x) / next.scale, beforeX);
  assert.equal((80 - next.y) / next.scale, beforeY);
  const placement = placeAgents(catalogFor('cast').agents, catalogFor('cast').workspaces);
  const line = handoffAnchors(placement, catalogFor('cast').handoffs[0]);
  assert.ok(line);
  assert.notEqual(line.x1, line.x2);
  const fitted = fitCamera({ w: 800, h: 600 }, { w: 1000, h: 700 });
  assert.ok(fitted.scale > 0);
});

test('the prototype route is development-only and does not touch the account client', () => {
  const page = fs.readFileSync(new URL('../website/app/app/(lab)/workspace-lab/page.tsx', import.meta.url), 'utf8');
  const layout = fs.readFileSync(new URL('../website/app/app/(lab)/layout.tsx', import.meta.url), 'utf8');
  const middleware = fs.readFileSync(new URL('../website/middleware.ts', import.meta.url), 'utf8');
  const model = fs.readFileSync(new URL('../website/lib/living/model.ts', import.meta.url), 'utf8');
  const views = fs.readFileSync(new URL('../website/components/living/views.tsx', import.meta.url), 'utf8');
  const living = fs.readFileSync(new URL('../website/components/living/LivingHQ.tsx', import.meta.url), 'utf8');
  const folder = ['LivingHQ.tsx', 'views.tsx', 'Floor.tsx', 'Inspector.tsx', 'ui.tsx'].map(name => (
    fs.readFileSync(new URL(`../website/components/living/${name}`, import.meta.url), 'utf8')
  )).join('\n');
  assert.match(page, /NODE_ENV === 'production'/);
  assert.match(page, /notFound\(\)/);
  assert.match(layout, /notFound\(\)/);
  assert.match(middleware, /workspace-lab/);
  assert.match(views, /Every workforce starts with one/);
  assert.match(living, /Not sent to a runtime/);
  assert.match(folder, /not confirmed/i);
  assert.doesNotMatch(folder + model, /@\/lib\/supabase|from '@\/lib\/actions'|service_role|ahq_[a-zA-Z0-9]{8,}/);
  for (const label of ['Headquarters', 'Workforce', 'Missions', 'Activity', 'Needs You', 'Economics', 'Connections']) {
    assert.match(model, new RegExp(label));
  }
});
