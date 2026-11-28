'use client';

import { useMemo, useState } from 'react';
import { Activity, Bell, Bot, LayoutDashboard, ListTodo, Menu, Search } from 'lucide-react';
import { AgentMark, CommandStatus, EmptyState, Metric } from '@/components/hq/ui';

type ViewId = 'overview' | 'workforce' | 'tasks' | 'activity' | 'attention';
type Connection = 'current' | 'expired' | 'none';

interface DemoAgent {
  id: string;
  name: string;
  role: string;
  origin: string;
  gradKey: string;
  workspaceId: string;
  connection: Connection;
  activity: string;
}

interface DemoCommand {
  id: string;
  agentId: string;
  command: string;
  status: string;
  when: string;
}

const WORKSPACES = [
  { id: 'all', name: 'All sample workspaces' },
  { id: 'northwind', name: 'Northwind Finance' },
  { id: 'harbor', name: 'Harbor Research' },
  { id: 'field', name: 'Field Operations' },
];

const AGENTS: DemoAgent[] = [
  {
    id: 'ledger',
    name: 'Ledger',
    role: 'Close checklist',
    origin: 'Sample runtime',
    gradKey: 'ab',
    workspaceId: 'northwind',
    connection: 'current',
    activity: 'Reading the exception list',
  },
  {
    id: 'audit',
    name: 'Audit',
    role: 'Exception review',
    origin: 'Sample runtime',
    gradKey: 'bb',
    workspaceId: 'northwind',
    connection: 'expired',
    activity: 'Last check-in is stale',
  },
  {
    id: 'atlas',
    name: 'Atlas',
    role: 'Source research',
    origin: 'Sample runtime',
    gradKey: 'bc',
    workspaceId: 'harbor',
    connection: 'current',
    activity: 'Waiting for an assignment',
  },
  {
    id: 'quay',
    name: 'Quay',
    role: 'Process monitor',
    origin: 'Sample runtime',
    gradKey: 'ca',
    workspaceId: 'field',
    connection: 'none',
    activity: 'No check-in on file',
  },
];

const COMMANDS: DemoCommand[] = [
  { id: 'c1', agentId: 'ledger', command: 'Prepare the month-end exception list', status: 'in_progress', when: 'Now' },
  { id: 'c2', agentId: 'ledger', command: 'Confirm a vendor payment over the review line', status: 'needs_review', when: 'Waiting' },
  { id: 'c3', agentId: 'audit', command: 'Read the open exceptions', status: 'claimed', when: 'Now' },
  { id: 'c4', agentId: 'atlas', command: 'Collect sources for the competitor brief', status: 'pending', when: 'Queued' },
  { id: 'c5', agentId: 'atlas', command: 'File the source list', status: 'done', when: 'Filed' },
  { id: 'c6', agentId: 'quay', command: 'The nightly import reported an error', status: 'failed', when: 'Failed' },
];

const ACTIVITY = [
  { id: 'a1', agentId: 'ledger', text: 'Ledger accepted the close checklist' },
  { id: 'a2', agentId: 'atlas', text: 'Atlas is waiting to be claimed' },
  { id: 'a3', agentId: 'quay', text: 'Quay reported a failed import' },
  { id: 'a4', agentId: 'audit', text: 'Audit has not checked in' },
];

const VIEWS: { id: ViewId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'workforce', label: 'AI Workforce', icon: Bot },
  { id: 'tasks', label: 'Tasks', icon: ListTodo },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'attention', label: 'Needs You', icon: Bell },
];

const CONNECTION_LABEL: Record<Connection, { tone: string; label: string }> = {
  current: { tone: 'live', label: 'Connected' },
  expired: { tone: 'expired', label: 'Check-in stale' },
  none: { tone: 'offline', label: 'No check-in' },
};

function workspaceName(id: string) {
  return WORKSPACES.find(item => item.id === id)?.name ?? 'Sample workspace';
}

export function ProductDemo() {
  const [view, setView] = useState<ViewId>('overview');
  const [workspace, setWorkspace] = useState('all');
  const [agentId, setAgentId] = useState<string | null>(null);
  const [commandId, setCommandId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  const roster = useMemo(() => {
    const q = query.trim().toLowerCase();
    return AGENTS.filter(agent => {
      if (workspace !== 'all' && agent.workspaceId !== workspace) return false;
      if (!q) return true;
      return `${agent.name} ${agent.role}`.toLowerCase().includes(q);
    });
  }, [workspace, query]);

  const commands = useMemo(() => {
    const ids = new Set(roster.map(agent => agent.id));
    const q = query.trim().toLowerCase();
    return COMMANDS.filter(command => {
      if (!ids.has(command.agentId)) return false;
      if (agentId && command.agentId !== agentId) return false;
      if (!q) return true;
      return command.command.toLowerCase().includes(q);
    });
  }, [roster, agentId, query]);

  const attention = useMemo(() => {
    const items: { id: string; title: string; detail: string; agentId: string }[] = [];
    for (const command of commands) {
      if (command.status !== 'failed' && command.status !== 'needs_review') continue;
      items.push({
        id: command.id,
        title: command.status === 'failed' ? 'Assignment failed' : 'Needs a person',
        detail: command.command,
        agentId: command.agentId,
      });
    }
    for (const agent of roster) {
      if (agentId && agent.id !== agentId) continue;
      if (agent.connection === 'current') continue;
      items.push({
        id: `beat-${agent.id}`,
        title: agent.connection === 'expired' ? `${agent.name} check-in is stale` : `${agent.name} has no check-in`,
        detail: 'Shown so the queue is visible. Not a live runtime.',
        agentId: agent.id,
      });
    }
    return items;
  }, [commands, roster, agentId]);

  const scoped = agentId ? roster.filter(agent => agent.id === agentId) : roster;
  const working = commands.filter(command => ['claimed', 'acknowledged', 'in_progress'].includes(command.status)).length;
  const visibleCommands = view === 'overview' ? commands.filter(command => command.status !== 'done') : commands;
  const selected = COMMANDS.find(command => command.id === commandId && commands.some(item => item.id === command.id)) ?? null;
  const activeView = VIEWS.find(item => item.id === view) ?? VIEWS[0];

  function chooseWorkspace(id: string) {
    setWorkspace(id);
    setAgentId(null);
    setCommandId(null);
  }

  function chooseAgent(id: string) {
    setAgentId(current => (current === id ? null : id));
    setCommandId(null);
    setMenuOpen(false);
  }

  function chooseView(id: ViewId) {
    setView(id);
    setMenuOpen(false);
  }

  return (
    <div className="demo-frame">
      <div className="demo-chrome">
        <span className="demo-dots" aria-hidden="true"><i /><i /><i /></span>
        <p>Demonstration · sample data · not live activity</p>
        <span className="demo-chrome-side">Desktop preview</span>
      </div>
      <div className="demo-app">
        <div className="shell">
          <aside className={menuOpen ? 'sidebar open' : 'sidebar'} aria-label="Sample navigation">
            <p className="side-logo">Agent<span>HQ</span></p>
            <div className="nav-group">
              <p>Sample workspace</p>
              {VIEWS.map(item => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={active ? 'nav-item active' : 'nav-item'}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => chooseView(item.id)}
                  >
                    <Icon size={16} strokeWidth={1.75} />
                    <span>{item.label}</span>
                    {item.id === 'attention' && attention.length > 0 ? <em>{attention.length}</em> : null}
                  </button>
                );
              })}
            </div>
          </aside>
          <div className="workspace">
            <header className="topbar">
              <button
                className="icon-btn menu-btn"
                type="button"
                aria-label={menuOpen ? 'Close sample navigation' : 'Open sample navigation'}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(value => !value)}
              >
                <Menu size={18} />
              </button>
              <div className="account-lock">
                <span className="eyebrow">Account</span>
                <strong>Sample account</strong>
              </div>
              <label className="workspace-select">
                <span className="eyebrow">Workspace</span>
                <select
                  value={workspace}
                  aria-label="Sample workspace"
                  onChange={event => chooseWorkspace(event.target.value)}
                >
                  {WORKSPACES.map(item => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>
              <form
                className="search"
                role="search"
                onSubmit={event => event.preventDefault()}
              >
                <Search size={15} />
                <input
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Filter this sample"
                  aria-label="Filter the demonstration"
                />
              </form>
              <span className="pill neutral">Sample data</span>
            </header>
            <div className={view === 'overview' ? 'content demo-overview' : 'content'} aria-labelledby="demo-view-title">
              <header className="page-header">
                <div>
                  <p className="eyebrow">{workspace === 'all' ? 'All sample workspaces' : workspaceName(workspace)}</p>
                  <h3 id="demo-view-title">{activeView.label}</h3>
                  <p className="lede">
                    {agentId
                      ? `Showing ${AGENTS.find(agent => agent.id === agentId)?.name ?? 'one agent'}. Not live agent activity.`
                      : 'Not live agent activity.'}
                  </p>
                </div>
              </header>

              {view === 'overview' || view === 'workforce' ? (
                <section className="metric-grid" aria-label="Sample counts">
                  <Metric label="Agents" value={scoped.length} detail="In this view" />
                  <Metric label="Connected" value={scoped.filter(agent => agent.connection === 'current').length} detail="Check-in current" />
                  <Metric label="Active" value={working} detail="Assignments underway" />
                  <Metric label="Needs a person" value={attention.length} detail="Waiting for review" />
                </section>
              ) : null}

              {roster.length === 0 ? (
                <EmptyState
                  title="No sample agents in this view"
                  body="Choose another workspace or clear the filter. This sample does not fall back to live data."
                />
              ) : null}

              {(view === 'overview' || view === 'workforce') && roster.length > 0 ? (
                <section className="panel registry">
                  <h3>Agent registry</h3>
                  <ul className="roster demo-roster">
                    {roster.map(agent => (
                      <li key={agent.id}>
                        <button
                          type="button"
                          className={agentId === agent.id ? 'agent-link demo-agent selected' : 'agent-link demo-agent'}
                          aria-pressed={agentId === agent.id}
                          onClick={() => chooseAgent(agent.id)}
                        >
                          <AgentMark agent={{ name: agent.name, gradKey: agent.gradKey, avatarUrl: null }} />
                          <span>
                            <strong>{agent.name}</strong>
                            <span className="muted">{agent.role} · {workspaceName(agent.workspaceId)}</span>
                          </span>
                        </button>
                        <span className={`pill ${CONNECTION_LABEL[agent.connection].tone}`}>
                          {CONNECTION_LABEL[agent.connection].label}
                        </span>
                        <span className="muted demo-activity">{agent.activity}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {(view === 'overview' || view === 'tasks') && roster.length > 0 ? (
                <section className="panel tasks">
                  <h3>{view === 'overview' ? 'Active assignments' : 'Task status'}</h3>
                  {visibleCommands.length === 0 ? (
                    <p className="muted">No sample assignments match this filter.</p>
                  ) : view === 'overview' ? (
                    <ul className="demo-assignments">
                      {visibleCommands.map(command => {
                        const agent = AGENTS.find(item => item.id === command.agentId);
                        return (
                          <li key={command.id}>
                            <button type="button" className="text-button" onClick={() => setCommandId(command.id)}>
                              {command.command}
                            </button>
                            <span className="muted">{agent?.name}</span>
                            <CommandStatus status={command.status} />
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="table-wrap">
                      <table className="data">
                        <thead>
                          <tr>
                            <th>Assignment</th>
                            <th>Agent</th>
                            <th>Status</th>
                            <th>When</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleCommands.map(command => {
                            const agent = AGENTS.find(item => item.id === command.agentId);
                            return (
                              <tr key={command.id} className={commandId === command.id ? 'is-selected' : undefined}>
                                <td>
                                  <button type="button" className="text-button" onClick={() => setCommandId(command.id)}>
                                    {command.command}
                                  </button>
                                </td>
                                <td>{agent?.name ?? 'Sample agent'}</td>
                                <td><CommandStatus status={command.status} /></td>
                                <td>{command.when}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {selected ? (
                    <div className="banner">
                      <strong>Sample detail</strong>
                      <p>
                        {selected.status === 'done'
                          ? 'Demonstration result. No runtime produced this row.'
                          : selected.status === 'failed'
                            ? 'Included so the queue has something to review. No system failed.'
                            : 'No result yet. A live runtime has not reported one.'}
                      </p>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {(view === 'overview' || view === 'activity') && roster.length > 0 ? (
                <section className="panel activity">
                  <h3>Recent activity</h3>
                  <ul className="feed">
                    {ACTIVITY.filter(item => roster.some(agent => agent.id === item.agentId) && (!agentId || item.agentId === agentId)).map(item => (
                      <li key={item.id}>{item.text}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {(view === 'overview' || view === 'attention') && roster.length > 0 ? (
                <section className="panel queue">
                  <h3>Needs a person</h3>
                  {attention.length === 0 ? (
                    <p className="muted">Nothing in this sample needs a person.</p>
                  ) : (
                    <ul className="attention">
                      {attention.map(item => (
                        <li key={item.id}>
                          <button type="button" className="text-button" onClick={() => chooseAgent(item.agentId)}>
                            {item.title}
                          </button>
                          <p>{item.detail}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
