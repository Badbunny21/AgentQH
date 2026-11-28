'use client';

import { X } from 'lucide-react';
import {
  EXAMPLE_MONTHLY,
  STATUS_LABEL,
  assignmentsForAgent,
  filteredEvents,
  isOpenStatus,
  money,
  workspaceName,
  type Agent,
  type Catalog,
  type CommandStatus,
} from '@/lib/living/model';
import { Mark, Pip, PRESENCE_LABEL } from './ui';

export function Inspector({
  agent,
  catalog,
  onClose,
  onStop,
  onOpenMission,
}: {
  agent: Agent;
  catalog: Catalog;
  onClose: () => void;
  onStop: (assignment: { id: string; status: CommandStatus; title: string }) => void;
  onOpenMission: (missionId: string) => void;
}) {
  const assignments = assignmentsForAgent(catalog.assignments, agent.id);
  const current = assignments.find(item => isOpenStatus(item.status)) ?? assignments[0] ?? null;
  const events = filteredEvents(catalog, {
    activityAgent: agent.id,
    activityWorkspace: 'all',
    activityAssignment: 'all',
    activityCategory: 'all',
  }).slice(0, 5);
  const handoff = catalog.handoffs.find(item => item.fromAgentId === agent.id || item.toAgentId === agent.id);
  const example = EXAMPLE_MONTHLY[agent.id];
  const results = assignments.filter(item => item.result);
  const errors = assignments.filter(item => item.error);
  const workspace = workspaceName(catalog.workspaces, agent.workspaceId);

  return (
    <div className="lv-aside">
      <div className="lv-inspector-bar">
        <p className="lv-kicker">Agent</p>
        <button type="button" className="lv-close" aria-label="Close inspector" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="lv-identity">
        <Mark name={agent.name} gradKey={agent.gradKey} size={48} />
        <div>
          <h2>{agent.name}</h2>
          <p>{agent.specialization}</p>
        </div>
      </div>
      {agent.layoutStudy ? <p className="lv-note">Layout station. It exists so dense rosters can be reviewed. It is not part of the named cast.</p> : null}
      <dl className="lv-spec">
        <div><dt>Runtime</dt><dd>{agent.runtime}</dd></div>
        <div><dt>Connection</dt><dd className="lv-presence"><Pip connection={agent.connection} />{PRESENCE_LABEL[agent.connection]}</dd></div>
        <div><dt>Heartbeat</dt><dd>{agent.lastHeartbeat ? `${agent.lastHeartbeat} · sample clock` : 'None'}<br />{agent.heartbeatDetail}</dd></div>
        <div><dt>Workspace</dt><dd>{workspace}</dd></div>
        <div>
          <dt>Assignment</dt>
          <dd>
            {current ? (
              <>
                <button type="button" className="lv-text" onClick={() => onOpenMission(current.missionId)}>{current.title}</button>
                <br />{STATUS_LABEL[current.status]} · {current.at}
              </>
            ) : 'No assignment'}
          </dd>
        </div>
        <div>
          <dt>Events</dt>
          <dd>
            {events.length === 0 ? 'No events in this sample.' : events.map(event => (
              <span key={event.id} style={{ display: 'block', marginBottom: 6 }}>
                {event.at} · {event.source === 'mobile' ? 'Mobile activity' : 'Runtime report'} · {event.message}
              </span>
            ))}
          </dd>
        </div>
        <div>
          <dt>Results</dt>
          <dd>{results.length === 0 ? 'No result recorded.' : results.map(item => <span key={item.id} style={{ display: 'block' }}>{item.result}</span>)}</dd>
        </div>
        <div>
          <dt>Errors</dt>
          <dd>{errors.length === 0 ? 'No error recorded.' : errors.map(item => <span key={item.id} style={{ display: 'block' }}>{item.error}</span>)}</dd>
        </div>
        <div><dt>Connection setup</dt><dd>{agent.connectorNote}</dd></div>
        <div>
          <dt>Operating cost</dt>
          <dd>
            Measured: not reported.
            {example == null ? ' No example is attached to this agent.' : ` Example in this sample: ${money(example)} this month.`}
          </dd>
        </div>
      </dl>
      {handoff ? <p className="lv-warn">{handoff.summary}</p> : null}
      {current && (isOpenStatus(current.status) || current.status === 'needs_review') ? (
        <>
          <div className="lv-actions">
            <button type="button" className="lv-quiet" onClick={() => onStop({ id: current.id, status: current.status, title: current.title })}>
              Stop in Agent HQ
            </button>
          </div>
          <p className="lv-note">This marks the assignment stopped inside Agent HQ. The runtime has not confirmed it.</p>
        </>
      ) : null}
    </div>
  );
}
