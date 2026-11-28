'use client';

import {
  activeAssignment,
  assignmentsFor,
  statusLabel,
  supervisionFor,
  type FloorScope,
  type InspectorPreview,
  type SampleEvent,
} from '@/lib/commandCenter/model';
import { ConnectionText, HumanMark, Mark } from '@/components/command/ui';

export function Inspector({
  scope,
  agentId,
  humanId,
  handoffId,
  preview,
  onClose,
  onSelectAgent,
  onRetry,
}: {
  scope: FloorScope;
  agentId: string | null;
  humanId: string | null;
  handoffId: string | null;
  preview: InspectorPreview;
  onClose: () => void;
  onSelectAgent: (agentId: string) => void;
  onRetry: () => void;
}) {
  const agent = scope.agents.find(item => item.id === agentId) ?? null;
  const human = scope.humans.find(item => item.id === humanId) ?? null;
  const title = agent?.name ?? human?.name ?? 'Detail';

  return (
    <aside className="cc-inspector" aria-labelledby="inspector-title">
      <header className="cc-inspector-bar">
        <p className="cc-kicker">Inspector · sample record</p>
        <button type="button" onClick={onClose} aria-label="Close inspector">Close</button>
      </header>
      {preview === 'loading' ? (
        <div className="cc-inspector-body" aria-busy="true" aria-live="polite">
          <h2 id="inspector-title">Loading sample detail</h2>
          <p className="cc-quiet">Reading the demonstration record for {title}. Your account is not queried.</p>
          <span className="cc-skeleton" />
          <span className="cc-skeleton cc-skeleton-short" />
          <span className="cc-skeleton" />
        </div>
      ) : null}
      {preview === 'error' ? (
        <div className="cc-inspector-body" role="alert">
          <h2 id="inspector-title">Could not load this detail</h2>
          <p>The preview failed to read the sample record. Nothing was requested from your account.</p>
          <button type="button" className="cc-submit" onClick={onRetry}>Try again</button>
        </div>
      ) : null}
      {preview === 'ready' && agent ? <AgentDetail scope={scope} agentId={agent.id} handoffId={handoffId} onSelectAgent={onSelectAgent} /> : null}
      {preview === 'ready' && !agent && human ? <HumanDetail scope={scope} humanId={human.id} onSelectAgent={onSelectAgent} /> : null}
    </aside>
  );
}

function AgentDetail({
  scope,
  agentId,
  handoffId,
  onSelectAgent,
}: {
  scope: FloorScope;
  agentId: string;
  handoffId: string | null;
  onSelectAgent: (agentId: string) => void;
}) {
  const agent = scope.agents.find(item => item.id === agentId);
  if (!agent) return null;
  const department = scope.departments.find(item => item.id === agent.departmentId);
  const workspace = scope.workspaces.find(item => item.id === department?.workspaceId);
  const own = assignmentsFor(scope.assignments, agent.id);
  const current = activeAssignment(own);
  const supervision = supervisionFor(agent, scope);
  const handoff = scope.handoffs.find(item => item.id === handoffId) ?? null;
  const activity = activityFor(agent.id, scope);
  const results = own.filter(item => item.result);
  const errors = own.filter(item => item.error);

  return (
    <div className="cc-inspector-body">
      <div className="cc-identity">
        <Mark name={agent.name} gradKey={agent.gradKey} />
        <div>
          <h2 id="inspector-title">{agent.name}</h2>
          <p>{agent.specialization}</p>
        </div>
      </div>
      <dl className="cc-facts">
        <div><dt>Department</dt><dd>{department?.name ?? 'Not in this scope'}</dd></div>
        <div><dt>Workspace</dt><dd>{workspace?.name ?? 'Not in this scope'}</dd></div>
        <div><dt>Runtime</dt><dd>{agent.runtime}</dd></div>
        <div><dt>Connection</dt><dd><ConnectionText connection={agent.connection} /></dd></div>
        <div>
          <dt>Supervisor</dt>
          <dd>
            {supervision.human && supervision.perAgent ? `${supervision.human.name} · ${supervision.human.title}. Sample supervision record.` : null}
            {supervision.human && !supervision.perAgent ? `${supervision.human.name} is named on the department. No per-agent supervision record is in the sample.` : null}
            {!supervision.human ? 'No supervisor configured in the sample.' : null}
          </dd>
        </div>
      </dl>

      {handoff ? (
        <section className="cc-callout">
          <p className="cc-kicker">Sample handoff</p>
          <p>{handoff.summary}</p>
          <p className="cc-quiet">
            {nameOf(scope, handoff.fromAgentId)} transferred this to {nameOf(scope, handoff.toAgentId)}.
            The line on the map is this record. It is not an inferred link.
          </p>
          <div className="cc-callout-actions">
            <button type="button" className="cc-text-btn" onClick={() => onSelectAgent(handoff.fromAgentId)}>Open {nameOf(scope, handoff.fromAgentId)}</button>
            <button type="button" className="cc-text-btn" onClick={() => onSelectAgent(handoff.toAgentId)}>Open {nameOf(scope, handoff.toAgentId)}</button>
          </div>
        </section>
      ) : null}

      <section>
        <h3>Assignments</h3>
        {own.length === 0 ? <p className="cc-quiet">No assignments in the sample log.</p> : (
          <ul className="cc-mini-list">
            {own.map(item => (
              <li key={item.id}>
                <strong>{item.title}</strong>
                <span>{statusLabel(item.status)} · {item.at}{item.id === current?.id ? ' · Current' : ''}{item.simulated ? ' · Simulated in this preview' : ' · Sample'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3>Recent activity</h3>
        {activity.length === 0 ? <p className="cc-quiet">No execution activity in the sample log.</p> : (
          <ul className="cc-mini-list">
            {activity.map(event => (
              <li key={event.id}>
                <strong>{event.message}</strong>
                <span>{event.at}{event.simulated ? ' · Simulated' : ' · Sample log'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3>Results</h3>
        {results.length === 0 ? <p className="cc-quiet">No result recorded.</p> : results.map(item => <p key={item.id}>{item.result}</p>)}
      </section>

      <section>
        <h3>Errors</h3>
        {errors.length === 0 ? <p className="cc-quiet">No error recorded.</p> : errors.map(item => <p key={item.id} className="cc-error-copy">{item.error}</p>)}
      </section>

      <section>
        <h3>Permissions</h3>
        {agent.permissions ? (
          <>
            <ul className="cc-mini-list">
              {agent.permissions.map(permission => <li key={permission}><strong>{permission}</strong></li>)}
            </ul>
            <p className="cc-quiet">Sample labels. Agent HQ is not enforcing these.</p>
          </>
        ) : <p className="cc-quiet">No permission record.</p>}
      </section>

      <section>
        <h3>Operating cost</h3>
        <p className="cc-quiet">No verified operating cost. This preview does not estimate one.</p>
      </section>
    </div>
  );
}

function HumanDetail({
  scope,
  humanId,
  onSelectAgent,
}: {
  scope: FloorScope;
  humanId: string;
  onSelectAgent: (agentId: string) => void;
}) {
  const human = scope.humans.find(item => item.id === humanId);
  if (!human) return null;
  const records = scope.relationships.filter(item => item.kind === 'supervises' && item.fromId === human.id && item.sample);
  const namedOn = scope.departments.filter(item => item.supervisorId === human.id);
  return (
    <div className="cc-inspector-body">
      <div className="cc-identity">
        <HumanMark name={human.name} />
        <div>
          <h2 id="inspector-title">{human.name}</h2>
          <p>{human.title}</p>
        </div>
      </div>
      <p className="cc-kicker">Person · not an agent</p>
      <section>
        <h3>Supervision records</h3>
        {records.length === 0 ? (
          <p className="cc-quiet">
            No per-agent supervision records.
            {namedOn.length > 0 ? ` Named on ${namedOn.map(item => item.name).join(', ')}.` : ''}
          </p>
        ) : (
          <ul className="cc-mini-list">
            {records.map(record => {
              const agent = scope.agents.find(item => item.id === record.toId);
              if (!agent) return null;
              return (
                <li key={record.id}>
                  <button type="button" className="cc-text-btn" onClick={() => onSelectAgent(agent.id)}>{agent.name}</button>
                  <span>Sample relationship · supervises</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section>
        <h3>Assignments</h3>
        <p className="cc-quiet">People do not receive runtime assignments. Use one connected agent in the command bar.</p>
      </section>
    </div>
  );
}

function activityFor(agentId: string, scope: FloorScope): SampleEvent[] {
  return scope.events.filter(event => {
    if (event.agentId === agentId) return true;
    if (!event.handoffId) return false;
    const handoff = scope.handoffs.find(item => item.id === event.handoffId);
    return Boolean(handoff && (handoff.fromAgentId === agentId || handoff.toAgentId === agentId) && event.agentId !== agentId);
  });
}

function nameOf(scope: FloorScope, agentId: string): string {
  return scope.agents.find(agent => agent.id === agentId)?.name ?? 'Agent';
}
