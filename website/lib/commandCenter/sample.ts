/** Demonstration roster. Relationships are listed explicitly. Costs are null. Nothing here is a live runtime. */

import type {
  SampleAgent,
  SampleAssignment,
  SampleCatalog,
  SampleDepartment,
  SampleEvent,
  SampleHandoff,
  SampleHuman,
  SampleOrganization,
  SampleRelationship,
  SampleWorkspace,
} from './model';

const organizations: SampleOrganization[] = [
  { id: 'northwind', name: 'Northwind & Co' },
  { id: 'harbor', name: 'Harbor Studio' },
];

const workspaces: SampleWorkspace[] = [
  { id: 'finance', organizationId: 'northwind', name: 'Finance Close' },
  { id: 'research', organizationId: 'northwind', name: 'Client Research' },
  { id: 'field', organizationId: 'northwind', name: 'Field Operations' },
  { id: 'studio', organizationId: 'harbor', name: 'Studio Desk' },
];

const departments: SampleDepartment[] = [
  { id: 'controllership', workspaceId: 'finance', name: 'Controllership', order: 1, supervisorId: 'mara' },
  { id: 'audit', workspaceId: 'finance', name: 'Audit', order: 2, supervisorId: 'imani' },
  { id: 'sources', workspaceId: 'research', name: 'Research', order: 3, supervisorId: 'elena' },
  { id: 'monitoring', workspaceId: 'field', name: 'Monitoring', order: 4, supervisorId: 'luis' },
  { id: 'editorial', workspaceId: 'studio', name: 'Editorial', order: 1, supervisorId: 'noah' },
];

const humans: SampleHuman[] = [
  { id: 'mara', name: 'Mara Chen', title: 'Controller' },
  { id: 'imani', name: 'Imani Okonkwo', title: 'Audit lead' },
  { id: 'elena', name: 'Elena Voss', title: 'Research editor' },
  { id: 'luis', name: 'Luis Ortega', title: 'Field supervisor' },
  { id: 'noah', name: 'Noah Pell', title: 'Managing editor' },
];

function agent(partial: Omit<SampleAgent, 'operatingCost'>): SampleAgent {
  return { ...partial, operatingCost: null };
}

const agents: SampleAgent[] = [
  agent({ id: 'ledger', name: 'Ledger', specialization: 'Close checklist', departmentId: 'controllership', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ab', permissions: ['Read the close folder', 'Write the exception list'] }),
  agent({ id: 'vale', name: 'Vale', specialization: 'Reconciliation', departmentId: 'controllership', runtime: 'Sample runtime', connection: 'connected', gradKey: 'bb', permissions: null }),
  agent({ id: 'pinion', name: 'Pinion', specialization: 'Vendor records', departmentId: 'controllership', runtime: 'Sample runtime', connection: 'connected', gradKey: 'bc', permissions: null }),
  agent({ id: 'sable', name: 'Sable', specialization: 'Policy check', departmentId: 'controllership', runtime: 'Sample runtime', connection: 'expired', gradKey: 'ca', permissions: null }),
  agent({ id: 'audit', name: 'Audit', specialization: 'Exception review', departmentId: 'audit', runtime: 'Sample runtime', connection: 'expired', gradKey: 'cc', permissions: null }),
  agent({ id: 'wren', name: 'Wren', specialization: 'Evidence log', departmentId: 'audit', runtime: 'Sample runtime', connection: 'connected', gradKey: 'aa', permissions: null }),
  agent({ id: 'calder', name: 'Calder', specialization: 'Sampling', departmentId: 'audit', runtime: 'No connector in the sample', connection: 'offline', gradKey: 'ab', permissions: null }),
  agent({ id: 'atlas', name: 'Atlas', specialization: 'Source research', departmentId: 'sources', runtime: 'Sample runtime', connection: 'connected', gradKey: 'bc', permissions: null }),
  agent({ id: 'folio', name: 'Folio', specialization: 'Citation check', departmentId: 'sources', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ca', permissions: null }),
  agent({ id: 'index', name: 'Index', specialization: 'Archive', departmentId: 'sources', runtime: 'No connector in the sample', connection: 'offline', gradKey: 'bb', permissions: null }),
  agent({ id: 'relay', name: 'Relay', specialization: 'Route exceptions', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ab', permissions: null }),
  agent({ id: 'beacon', name: 'Beacon', specialization: 'Signal check', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'bb', permissions: null }),
  agent({ id: 'quay', name: 'Quay', specialization: 'Process monitor', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'offline', gradKey: 'cc', permissions: null }),
  agent({ id: 'watch', name: 'Watch', specialization: 'Shift log', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'expired', gradKey: 'aa', permissions: null }),
  agent({ id: 'drift', name: 'Drift', specialization: 'Drift detection', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'expired', gradKey: 'bc', permissions: null }),
  agent({ id: 'keep', name: 'Keep', specialization: 'Record keeping', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ca', permissions: null }),
  agent({ id: 'dock', name: 'Dock', specialization: 'Arrival log', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ab', permissions: null }),
  agent({ id: 'tide', name: 'Tide', specialization: 'Cycle timing', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'bb', permissions: null }),
  agent({ id: 'range', name: 'Range', specialization: 'Coverage', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'cc', permissions: null }),
  agent({ id: 'signal', name: 'Signal', specialization: 'Alert intake', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'aa', permissions: null }),
  agent({ id: 'kiln', name: 'Kiln', specialization: 'Batch status', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'bc', permissions: null }),
  agent({ id: 'meridian', name: 'Meridian', specialization: 'Cutoff time', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ca', permissions: null }),
  agent({ id: 'parcel', name: 'Parcel', specialization: 'Intake', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ab', permissions: null }),
  agent({ id: 'route', name: 'Route', specialization: 'Path check', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'bb', permissions: null }),
  agent({ id: 'north', name: 'North', specialization: 'Region notes', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'cc', permissions: null }),
  agent({ id: 'lane', name: 'Lane', specialization: 'Lane status', departmentId: 'monitoring', runtime: 'Sample runtime', connection: 'connected', gradKey: 'aa', permissions: null }),
  agent({ id: 'marlowe', name: 'Marlowe', specialization: 'Draft review', departmentId: 'editorial', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ca', permissions: null }),
  agent({ id: 'quill', name: 'Quill', specialization: 'Style notes', departmentId: 'editorial', runtime: 'Sample runtime', connection: 'connected', gradKey: 'ab', permissions: null }),
  agent({ id: 'press', name: 'Press', specialization: 'Fact check', departmentId: 'editorial', runtime: 'Sample runtime', connection: 'expired', gradKey: 'bc', permissions: null }),
];

const assignments: SampleAssignment[] = [
  { id: 'close-list', agentId: 'ledger', title: 'Prepare the month-end exception list', status: 'in_progress', at: '09:02', result: null, error: null, simulated: false },
  { id: 'vendor-review', agentId: 'ledger', title: 'Confirm a vendor payment over the review line', status: 'needs_review', at: '08:30', result: null, error: null, simulated: false },
  { id: 'deposits', agentId: 'vale', title: 'Match the unsettled deposits', status: 'in_progress', at: '09:21', result: null, error: null, simulated: false },
  { id: 'vendors', agentId: 'pinion', title: 'File the vendor list', status: 'done', at: '08:55', result: 'Vendor list filed with 42 records. Sample result, written for the prototype.', error: null, simulated: false },
  { id: 'policy', agentId: 'sable', title: 'Read the open policy exceptions', status: 'claimed', at: '08:10', result: null, error: null, simulated: false },
  { id: 'audit-exceptions', agentId: 'audit', title: 'Review the exception list transferred from Ledger', status: 'claimed', at: '09:14', result: null, error: null, simulated: false },
  { id: 'evidence', agentId: 'wren', title: 'File the evidence index', status: 'pending', at: '09:05', result: null, error: null, simulated: false },
  { id: 'sources', agentId: 'atlas', title: 'Collect sources for the competitor brief', status: 'pending', at: '09:40', result: null, error: null, simulated: false },
  { id: 'citations', agentId: 'folio', title: 'File the citation list', status: 'done', at: '08:48', result: 'Citation list filed. Sample result, written for the prototype.', error: null, simulated: false },
  { id: 'routes', agentId: 'relay', title: 'Watch the route exceptions', status: 'in_progress', at: '09:11', result: null, error: null, simulated: false },
  { id: 'beacon-schedule', agentId: 'beacon', title: 'Confirm the beacon schedule', status: 'acknowledged', at: '09:08', result: null, error: null, simulated: false },
  { id: 'import-failed', agentId: 'quay', title: 'Run the nightly import', status: 'failed', at: '08:12', result: null, error: 'The import stopped after an unrecognized row. Sample error text.', simulated: false },
  { id: 'chapter', agentId: 'marlowe', title: 'Review the chapter summary', status: 'in_progress', at: '09:16', result: null, error: null, simulated: false },
  { id: 'quoted-figure', agentId: 'press', title: 'Confirm the quoted figure', status: 'needs_review', at: '07:40', result: null, error: null, simulated: false },
];

const handoffs: SampleHandoff[] = [
  {
    id: 'handoff-exceptions',
    fromAgentId: 'ledger',
    toAgentId: 'audit',
    assignmentId: 'audit-exceptions',
    summary: 'Sample handoff. Ledger transferred the exception list to Audit for review.',
    sample: true,
  },
];

const relationships: SampleRelationship[] = [
  { id: 'sup-ledger', kind: 'supervises', fromId: 'mara', toId: 'ledger', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-vale', kind: 'supervises', fromId: 'mara', toId: 'vale', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-pinion', kind: 'supervises', fromId: 'mara', toId: 'pinion', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-sable', kind: 'supervises', fromId: 'mara', toId: 'sable', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-audit', kind: 'supervises', fromId: 'imani', toId: 'audit', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-wren', kind: 'supervises', fromId: 'imani', toId: 'wren', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-calder', kind: 'supervises', fromId: 'imani', toId: 'calder', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-atlas', kind: 'supervises', fromId: 'elena', toId: 'atlas', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-folio', kind: 'supervises', fromId: 'elena', toId: 'folio', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-marlowe', kind: 'supervises', fromId: 'noah', toId: 'marlowe', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-quill', kind: 'supervises', fromId: 'noah', toId: 'quill', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'sup-press', kind: 'supervises', fromId: 'noah', toId: 'press', label: 'Sample relationship', sample: true, handoffId: null },
  { id: 'rel-handoff-exceptions', kind: 'handoff', fromId: 'ledger', toId: 'audit', label: 'Sample handoff', sample: true, handoffId: 'handoff-exceptions' },
];

const events: SampleEvent[] = [
  { id: 'ev-press', order: 1, at: '07:40', agentId: 'press', kind: 'review', message: 'Press asked for a person to confirm a quoted figure.', assignmentId: 'quoted-figure', handoffId: null, simulated: false },
  { id: 'ev-quay', order: 2, at: '08:12', agentId: 'quay', kind: 'failed', message: 'Quay reported a failed import.', assignmentId: 'import-failed', handoffId: null, simulated: false },
  { id: 'ev-folio', order: 3, at: '08:48', agentId: 'folio', kind: 'completed', message: 'Folio filed the citation list.', assignmentId: 'citations', handoffId: null, simulated: false },
  { id: 'ev-pinion', order: 4, at: '08:55', agentId: 'pinion', kind: 'completed', message: 'Pinion filed the vendor list.', assignmentId: 'vendors', handoffId: null, simulated: false },
  { id: 'ev-ledger', order: 5, at: '09:02', agentId: 'ledger', kind: 'accepted', message: 'Ledger accepted the close checklist.', assignmentId: 'close-list', handoffId: null, simulated: false },
  { id: 'ev-wren', order: 6, at: '09:05', agentId: 'wren', kind: 'queued', message: 'Wren is waiting to claim the evidence index.', assignmentId: 'evidence', handoffId: null, simulated: false },
  { id: 'ev-relay', order: 7, at: '09:11', agentId: 'relay', kind: 'working', message: 'Relay is watching the route exceptions.', assignmentId: 'routes', handoffId: null, simulated: false },
  { id: 'ev-handoff', order: 8, at: '09:14', agentId: 'audit', kind: 'handoff', message: 'Ledger transferred the exception list to Audit.', assignmentId: 'audit-exceptions', handoffId: 'handoff-exceptions', simulated: false },
  { id: 'ev-audit', order: 9, at: '09:18', agentId: 'audit', kind: 'heartbeat', message: "Audit's heartbeat is expired in the sample roster.", assignmentId: null, handoffId: null, simulated: false },
  { id: 'ev-vale', order: 10, at: '09:21', agentId: 'vale', kind: 'working', message: 'Vale is matching unsettled deposits.', assignmentId: 'deposits', handoffId: null, simulated: false },
  { id: 'ev-atlas', order: 11, at: '09:40', agentId: 'atlas', kind: 'queued', message: 'Atlas is waiting to claim the source brief.', assignmentId: 'sources', handoffId: null, simulated: false },
];

export const SAMPLE: SampleCatalog = {
  organizations,
  workspaces,
  departments,
  humans,
  agents,
  assignments,
  events,
  handoffs,
  relationships,
};

export const PERSPECTIVES = [
  { id: 'map' as const, label: 'Workforce map', shortcut: '1' },
  { id: 'operations' as const, label: 'Live operations', shortcut: '2' },
  { id: 'intelligence' as const, label: 'Business intelligence', shortcut: '3' },
];
