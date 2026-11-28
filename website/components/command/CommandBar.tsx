'use client';

import { useEffect, useState } from 'react';
import { connectedAgents, createQueueId, type CommandMode, type SampleAgent } from '@/lib/commandCenter/model';

export function CommandBar({
  agents,
  mode,
  selectedAgentId,
  onMode,
  onQueue,
}: {
  agents: readonly SampleAgent[];
  mode: CommandMode;
  selectedAgentId: string | null;
  onMode: (mode: CommandMode) => void;
  onQueue: (input: { id: string; agentId: string; title: string; agentName: string }) => void;
}) {
  const connected = connectedAgents(agents);
  const connectedIds = connected.map(agent => agent.id).join('|');
  const [draft, setDraft] = useState('');
  const [agentId, setAgentId] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const ids = connectedIds.split('|').filter(Boolean);
    setAgentId(current => {
      if (selectedAgentId && ids.includes(selectedAgentId)) return selectedAgentId;
      if (current && ids.includes(current)) return current;
      return '';
    });
  }, [selectedAgentId, connectedIds]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const agent = connected.find(item => item.id === agentId);
    const title = draft.trim();
    if (!agent || !title) return;
    onQueue({ id: createQueueId(), agentId: agent.id, title, agentName: agent.name });
    setDraft('');
    setNotice(`Queued for ${agent.name} in this preview only. It was not sent through the command protocol.`);
  }

  const canSubmit = mode === 'agent' && draft.trim().length > 0 && connected.some(agent => agent.id === agentId);

  return (
    <form className={mode === 'objective' ? 'cc-command cc-command-objective' : 'cc-command'} onSubmit={submit}>
      <div className="cc-modes" role="group" aria-label="How work is assigned">
        <button type="button" aria-pressed={mode === 'agent'} onClick={() => onMode('agent')}>One agent</button>
        <button type="button" aria-pressed={mode === 'objective'} onClick={() => onMode('objective')}>
          Objective
          <em>Planned</em>
        </button>
      </div>
      {mode === 'agent' ? (
        <>
          <label className="cc-command-field">
            <span>Assignment</span>
            <input
              value={draft}
              onChange={event => setDraft(event.target.value)}
              placeholder="Describe the assignment"
              maxLength={240}
              aria-describedby="command-note"
            />
          </label>
          <label className="cc-command-field">
            <span>Connected agent</span>
            <select value={agentId} onChange={event => setAgentId(event.target.value)} aria-describedby="command-note">
              <option value="">Choose a connected agent</option>
              {connected.map(agent => (
                <option key={agent.id} value={agent.id}>{agent.name} · {agent.specialization}</option>
              ))}
            </select>
          </label>
          <button className="cc-submit" type="submit" disabled={!canSubmit}>Queue assignment</button>
        </>
      ) : (
        <>
          <label className="cc-command-field">
            <span>Objective</span>
            <input disabled value="" placeholder="Describe a business objective" aria-describedby="command-note" />
          </label>
          <button className="cc-submit" type="button" disabled>Not available</button>
          <p className="cc-objective-copy" id="command-note">
            Multi-agent delegation is not implemented. An objective is not split across agents, and this preview will not invent a distribution.
          </p>
        </>
      )}
      {mode === 'agent' ? (
        <p className="cc-command-note" id="command-note">
          {connected.length === 0
            ? 'No connected agent in this view. Offline agents and expired heartbeats are omitted.'
            : 'Single-agent queue only. The assignment stays in this preview as Waiting for agent. The command protocol is not called.'}
        </p>
      ) : null}
      {notice ? <p className="cc-command-note" role="status">{notice}</p> : null}
    </form>
  );
}
