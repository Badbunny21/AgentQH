'use client';

import { useRef } from 'react';
import {
  activeAssignment,
  agentMatches,
  assignmentsFor,
  attentionReason,
  type FloorScope,
} from '@/lib/commandCenter/model';
import { ConnectionText, HumanMark, Mark } from '@/components/command/ui';

export function AgentList({
  scope,
  query,
  selectedAgentId,
  onSelectAgent,
  onSelectHuman,
}: {
  scope: FloorScope;
  query: string;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
  onSelectHuman: (humanId: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const groups = scope.departments.map(department => {
    const agents = scope.agents.filter(agent => {
      if (agent.departmentId !== department.id) return false;
      const assignment = activeAssignment(assignmentsFor(scope.assignments, agent.id));
      return agentMatches(agent, query, assignment?.title ?? '', department.name);
    });
    return { department, agents, workspaceName: scope.workspaces.find(item => item.id === department.workspaceId)?.name ?? '' };
  }).filter(group => group.agents.length > 0 || query.trim() === '');

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-agent-row]') ?? []);
    const index = buttons.findIndex(button => button === document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? Math.min(buttons.length - 1, index + 1) : Math.max(0, index - 1);
    buttons[next]?.focus();
  }

  if (groups.length === 0 || groups.every(group => group.agents.length === 0)) {
    return (
      <div className="cc-empty-lens">
        <h1>No matching agents</h1>
        <p>The sample roster has no agent for this search in the current organization, workspace, and department.</p>
      </div>
    );
  }

  return (
    <div className="cc-list" ref={listRef} onKeyDown={onKeyDown}>
      <h1 className="cc-lens-title">Workforce list</h1>
      <p className="cc-lens-note">Same sample roster as the map. Arrow keys move between agents.</p>
      {groups.map(group => {
        const supervisor = group.department.supervisorId
          ? scope.humans.find(human => human.id === group.department.supervisorId) ?? null
          : null;
        return (
          <section key={group.department.id} className="cc-list-group" aria-labelledby={`dept-${group.department.id}`}>
            <header className="cc-list-head">
              <div>
                <p className="cc-kicker">{group.workspaceName} · Sample</p>
                <h2 id={`dept-${group.department.id}`}>{group.department.name}</h2>
              </div>
              {supervisor ? (
                <button type="button" className="cc-supervisor cc-supervisor-inline" onClick={() => onSelectHuman(supervisor.id)}>
                  <HumanMark name={supervisor.name} />
                  <span>
                    <strong>{supervisor.name}</strong>
                    <em>Supervisor · {supervisor.title}</em>
                  </span>
                </button>
              ) : <p className="cc-quiet">No supervisor in the sample</p>}
            </header>
            {group.agents.length === 0 ? <p className="cc-quiet">No agents match in this department.</p> : (
              <ul className="cc-list-rows">
                {group.agents.map(agent => {
                  const assignment = activeAssignment(assignmentsFor(scope.assignments, agent.id));
                  const attention = attentionReason(agent, scope.assignments);
                  const selected = agent.id === selectedAgentId;
                  return (
                    <li key={agent.id}>
                      <button
                        type="button"
                        data-agent-row
                        className={selected ? 'cc-list-row is-selected' : 'cc-list-row'}
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => onSelectAgent(agent.id)}
                      >
                        <Mark name={agent.name} gradKey={agent.gradKey} />
                        <span className="cc-list-id">
                          <strong>{agent.name}</strong>
                          <em>{agent.specialization}</em>
                        </span>
                        <span className="cc-list-runtime">{agent.runtime}</span>
                        <ConnectionText connection={agent.connection} />
                        <span className="cc-list-assignment">{assignment ? assignment.title : 'No current assignment'}</span>
                        {attention ? <span className="cc-attention">{attention}</span> : <span className="cc-sr">No attention flag</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
