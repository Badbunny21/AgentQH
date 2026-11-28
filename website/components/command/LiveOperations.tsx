'use client';

import { useState } from 'react';
import { OPEN_COMMAND_STATUSES } from '@/lib/ops';
import {
  OPS_LENSES,
  opsCount,
  statusLabel,
  type FloorScope,
  type OpsLens,
  type SampleAgent,
} from '@/lib/commandCenter/model';
import { ConnectionText, Mark } from '@/components/command/ui';

const OPEN = new Set<string>(OPEN_COMMAND_STATUSES);

const KIND_LABEL: Record<string, string> = {
  accepted: 'Accepted',
  working: 'Working',
  completed: 'Completed',
  failed: 'Failed',
  review: 'Needs review',
  handoff: 'Sample handoff',
  heartbeat: 'Connection',
  queued: 'Queued',
};

export function LiveOperations({
  scope,
  lens,
  selectedAgentId,
  onLens,
  onSelectAgent,
  onSelectHandoff,
}: {
  scope: FloorScope;
  lens: OpsLens;
  selectedAgentId: string | null;
  onLens: (lens: OpsLens) => void;
  onSelectAgent: (agentId: string) => void;
  onSelectHandoff: (handoffId: string) => void;
}) {
  const [limitToAgent, setLimitToAgent] = useState(false);
  const selected = scope.agents.find(agent => agent.id === selectedAgentId) ?? null;
  const copy = OPS_LENSES.find(item => item.id === lens) ?? OPS_LENSES[0];
  const agents = limitToAgent && selected ? scope.agents.filter(agent => agent.id === selected.id) : scope.agents;
  const agentIds = new Set(agents.map(agent => agent.id));

  return (
    <div className="cc-ops">
      <nav className="cc-index" aria-label="Operations filters">
        {OPS_LENSES.map(item => (
          <button key={item.id} type="button" aria-pressed={item.id === lens} onClick={() => onLens(item.id)}>
            <span>{item.label}</span>
            <em>{opsCount(item.id, scope)}</em>
          </button>
        ))}
      </nav>
      <div className="cc-stream-wrap">
        <header className="cc-lens-head">
          <p className="cc-kicker">Sample log · not a live stream</p>
          <h1>{copy.label}</h1>
          <p>{copy.detail} Counts are rows in the current sample scope.</p>
          {selected ? (
            <button type="button" className="cc-text-btn" aria-pressed={limitToAgent} onClick={() => setLimitToAgent(value => !value)}>
              {limitToAgent ? `Showing ${selected.name} only` : `Limit to ${selected.name}`}
            </button>
          ) : null}
        </header>
        <Stream
          lens={lens}
          scope={scope}
          agents={agents}
          agentIds={agentIds}
          selectedAgentId={selectedAgentId}
          onSelectAgent={onSelectAgent}
          onSelectHandoff={onSelectHandoff}
        />
      </div>
    </div>
  );
}

function Stream({
  lens,
  scope,
  agents,
  agentIds,
  selectedAgentId,
  onSelectAgent,
  onSelectHandoff,
}: {
  lens: OpsLens;
  scope: FloorScope;
  agents: SampleAgent[];
  agentIds: Set<string>;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
  onSelectHandoff: (handoffId: string) => void;
}) {
  if (lens === 'log') {
    const events = scope.events.filter(event => agentIds.has(event.agentId));
    if (events.length === 0) return <Empty title="No sample events" body="This scope has no demonstration events. Agent HQ is not filling the gap with a live feed." />;
    return (
      <ol className="cc-stream">
        {events.map(event => {
          const agent = scope.agents.find(item => item.id === event.agentId);
          return (
            <li key={event.id} className={event.agentId === selectedAgentId ? 'is-selected' : undefined}>
              <time dateTime={event.at}>{event.at}</time>
              <article>
                <p className="cc-kicker">{KIND_LABEL[event.kind] ?? event.kind}{event.simulated ? ' · Simulated' : ''}</p>
                <h2>{event.message}</h2>
                {agent ? <AgentButton agent={agent} onSelect={onSelectAgent} /> : null}
                {event.handoffId ? (
                  <button type="button" className="cc-text-btn" onClick={() => onSelectHandoff(event.handoffId as string)}>Inspect sample handoff</button>
                ) : null}
              </article>
            </li>
          );
        })}
      </ol>
    );
  }

  if (lens === 'offline' || lens === 'health') {
    const rows = lens === 'offline' ? agents.filter(agent => agent.connection === 'offline') : agents;
    if (rows.length === 0) return <Empty title="No agents in this filter" body="The sample roster has no matching agent in the current scope." />;
    return (
      <ul className="cc-plain-list">
        {rows.map(agent => (
          <li key={agent.id}>
            <button type="button" className={agent.id === selectedAgentId ? 'cc-plain-row is-selected' : 'cc-plain-row'} onClick={() => onSelectAgent(agent.id)}>
              <Mark name={agent.name} gradKey={agent.gradKey} />
              <span><strong>{agent.name}</strong><em>{agent.specialization}</em></span>
              <ConnectionText connection={agent.connection} />
              <em className="cc-quiet">{agent.runtime}</em>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  if (lens === 'handoffs') {
    const handoffs = scope.handoffs.filter(item => agentIds.has(item.fromAgentId) || agentIds.has(item.toAgentId));
    if (handoffs.length === 0) return <Empty title="No handoffs" body="No sample transfer is recorded in this scope. Connections are not inferred from department membership." />;
    return (
      <ul className="cc-plain-list">
        {handoffs.map(handoff => {
          const from = scope.agents.find(agent => agent.id === handoff.fromAgentId);
          const to = scope.agents.find(agent => agent.id === handoff.toAgentId);
          const assignment = scope.assignments.find(item => item.id === handoff.assignmentId);
          return (
            <li key={handoff.id}>
              <button type="button" className="cc-plain-row" onClick={() => onSelectHandoff(handoff.id)}>
                <span>
                  <strong>{from?.name ?? 'Agent'} → {to?.name ?? 'Agent'}</strong>
                  <em>{handoff.summary}</em>
                </span>
                <em>{assignment ? statusLabel(assignment.status) : 'Assignment missing'}</em>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  const wanted = lens === 'active'
    ? scope.assignments.filter(item => agentIds.has(item.agentId) && OPEN.has(item.status))
    : lens === 'completed'
      ? scope.assignments.filter(item => agentIds.has(item.agentId) && item.status === 'done')
      : lens === 'failed'
        ? scope.assignments.filter(item => agentIds.has(item.agentId) && item.status === 'failed')
        : scope.assignments.filter(item => agentIds.has(item.agentId) && item.status === 'needs_review');

  if (wanted.length === 0) return <Empty title="Nothing in this filter" body="The sample assignment log has no row for this filter in the current scope." />;

  return (
    <ul className="cc-plain-list">
      {wanted.map(assignment => {
        const agent = scope.agents.find(item => item.id === assignment.agentId);
        return (
          <li key={assignment.id}>
            <button type="button" className={assignment.agentId === selectedAgentId ? 'cc-plain-row is-selected' : 'cc-plain-row'} onClick={() => onSelectAgent(assignment.agentId)}>
              {agent ? <Mark name={agent.name} gradKey={agent.gradKey} /> : null}
              <span>
                <strong>{assignment.title}</strong>
                <em>{agent?.name ?? 'Unknown agent'} · {assignment.at}{assignment.simulated ? ' · Simulated in this preview' : ' · Sample'}</em>
              </span>
              <em>{statusLabel(assignment.status)}</em>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function AgentButton({ agent, onSelect }: { agent: SampleAgent; onSelect: (agentId: string) => void }) {
  return (
    <button type="button" className="cc-inline-agent" onClick={() => onSelect(agent.id)}>
      <Mark name={agent.name} gradKey={agent.gradKey} />
      {agent.name}
    </button>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="cc-empty-inline">
      <h2>{title}</h2>
      <p>{body}</p>
    </div>
  );
}
