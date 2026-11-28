'use client';

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Bell,
  Cable,
  ChartColumn,
  Flag,
  Hexagon,
  PanelLeft,
  ScrollText,
  Search,
  Settings,
  Waypoints,
} from 'lucide-react';
import {
  NAV,
  SAMPLE_ORG,
  catalogFor,
  listIncidents,
  mergeCatalog,
  placeAgents,
  reduceLiving,
  visibleAgents,
  initialLivingState,
  type LivingState,
  type RosterSize,
  type SectionId,
  type StageState,
} from '@/lib/living/model';
import { Floor } from './Floor';
import { Inspector } from './Inspector';
import {
  ActivityView,
  ConnectView,
  EconomicsView,
  EmptyRoster,
  HqAside,
  MissionsView,
  NeedsView,
  Onboarding,
  SettingsView,
  agentById,
} from './views';
import './living.css';

const ICONS = {
  headquarters: Hexagon,
  workforce: Waypoints,
  missions: Flag,
  activity: ScrollText,
  needs: Bell,
  economics: ChartColumn,
  connections: Cable,
} as const;

const ROSTERS: { id: RosterSize; label: string }[] = [
  { id: 'empty', label: 'Empty account' },
  { id: 'one', label: 'One agent' },
  { id: 'five', label: 'Five agents' },
  { id: 'cast', label: 'Named cast' },
  { id: 'fifty', label: 'Fifty agents' },
  { id: 'hundreds', label: 'Hundreds of agents' },
];

function clock(date: Date): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(date);
}

export function LivingHQ() {
  const [state, dispatch] = useReducer(reduceLiving, initialLivingState);
  const [title, setTitle] = useState('');
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const [refreshNote, setRefreshNote] = useState('');
  const [live, setLive] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const seq = useRef(1);

  const base = useMemo(() => catalogFor(state.roster), [state.roster]);
  const catalog = useMemo(() => mergeCatalog(base, state), [base, state]);
  const shown = useMemo(() => visibleAgents(catalog, state), [catalog, state]);
  const placement = useMemo(() => placeAgents(shown, catalog.workspaces), [shown, catalog.workspaces]);
  const incidents = useMemo(() => listIncidents(catalog), [catalog]);
  const selected = agentById(catalog, state.agentId);
  const rosterEmpty = catalog.agents.length === 0;
  const filteredEmpty = !rosterEmpty && shown.length === 0;
  const floorSection = state.section === 'headquarters' || state.section === 'workforce';

  useEffect(() => {
    setRefreshedAt(clock(new Date()));
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      if (event.key === 'Escape') {
        dispatch({ type: 'clearSelection' });
        return;
      }
      if (typing) return;
      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function go(section: SectionId) {
    dispatch({ type: 'section', section });
  }

  function refresh() {
    if (state.stage === 'offline') {
      setRefreshNote('Refresh did not run. The prototype stage is set to offline.');
      setLive('Refresh did not run.');
      return;
    }
    setRefreshNote('');
    const stamp = clock(new Date());
    setRefreshedAt(stamp);
    setLive(`Refreshed at ${stamp}. No new events were added.`);
  }

  function queueFor(agentId: string, agentName: string, assignmentTitle: string) {
    const id = `preview-${seq.current}`;
    seq.current += 1;
    dispatch({ type: 'queue', id, agentId, agentName, title: assignmentTitle });
    setLive(`Queued for ${agentName}. Not sent to a runtime. Status is Waiting for agent.`);
    return id;
  }

  const showCommand = state.stage === 'ready' && ['headquarters', 'workforce', 'missions', 'needs'].includes(state.section) && !rosterEmpty;
  const showInspector = state.stage === 'ready' && selected != null && !(rosterEmpty && (state.section === 'headquarters' || state.section === 'workforce'));
  const showAside = state.stage === 'ready' && state.section === 'headquarters' && !showInspector && !rosterEmpty;

  let stageBody = null;
  if (state.stage === 'loading') {
    stageBody = (
      <div className="lv-state" role="status">
        <div className="lv-state-card">
          <div className="lv-loading-bar" />
          <h1>Loading the workspace</h1>
          <p className="lv-lede">Prototype state. Your account is not being queried.</p>
        </div>
      </div>
    );
  } else if (state.stage === 'error') {
    stageBody = (
      <div className="lv-state" role="alert">
        <div className="lv-state-card">
          <h1>The workspace did not load</h1>
          <p className="lv-lede">Prototype state. Nothing was read from your account.</p>
          <div className="lv-actions"><button type="button" className="lv-primary" onClick={() => dispatch({ type: 'stage', stage: 'ready' })}>Try again</button></div>
        </div>
      </div>
    );
  } else if (state.stage === 'offline') {
    stageBody = (
      <div className="lv-state" role="status">
        <div className="lv-state-card">
          <h1>This browser is offline</h1>
          <p className="lv-lede">The workspace cannot refresh. Nothing new is being polled.</p>
          <div className="lv-actions"><button type="button" className="lv-primary" onClick={() => dispatch({ type: 'stage', stage: 'ready' })}>Retry</button></div>
        </div>
      </div>
    );
  } else if (rosterEmpty && (state.section === 'headquarters' || state.section === 'workforce')) {
    stageBody = <Onboarding onConnect={() => go('connections')} onExplore={() => dispatch({ type: 'roster', roster: 'cast' })} />;
  } else if (rosterEmpty && state.section !== 'connections' && state.section !== 'settings') {
    stageBody = <EmptyRoster title={NAV.find(item => item.id === state.section)?.label ?? 'Workspace'} onBack={() => go('headquarters')} />;
  } else if (state.section === 'settings') {
    stageBody = <SettingsView />;
  } else if (state.section === 'connections') {
    stageBody = (
      <ConnectView
        state={state}
        onDraft={(connectName, connectSpecialization) => dispatch({ type: 'connectDraft', connectName, connectSpecialization })}
        onStep={connectStep => dispatch({ type: 'connectStep', connectStep })}
        onCheck={() => { dispatch({ type: 'checkHeartbeat' }); setLive('No runtime answered. The agent is not connected.'); }}
        onPreview={() => { dispatch({ type: 'previewConfirm' }); setLive('Opened the confirmation picture. No heartbeat arrived.'); }}
        onAdd={() => { dispatch({ type: 'addDraft' }); setLive('Draft added to the sample floor. It is not verified and was not saved.'); }}
        onQueue={() => {
          const name = state.connectName.trim();
          if (!name) return;
          dispatch({ type: 'addDraft' });
          queueFor('draft', name, 'Confirm the connector path');
          dispatch({ type: 'section', section: 'missions' });
        }}
      />
    );
  } else if (floorSection && filteredEmpty) {
    stageBody = (
      <div className="lv-state">
        <div className="lv-state-card">
          <h1>Nothing in this view</h1>
          <p className="lv-lede">No agent matches the workspace, connection filter, or both.</p>
          <div className="lv-actions">
            <button type="button" className="lv-primary" onClick={() => { dispatch({ type: 'workspace', workspaceId: 'all' }); dispatch({ type: 'connection', connection: 'all' }); dispatch({ type: 'query', query: '' }); }}>Clear filters</button>
          </div>
        </div>
      </div>
    );
  } else if (floorSection) {
    stageBody = (
      <Floor
        agents={shown}
        assignments={catalog.assignments}
        placement={placement}
        handoffs={catalog.handoffs}
        workspaces={catalog.workspaces}
        query={state.query}
        selectedAgentId={state.agentId}
        listMode={state.listMode}
        onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
      />
    );
  } else if (state.section === 'missions') {
    stageBody = (
      <MissionsView
        catalog={catalog}
        missionId={state.missionId}
        onSelectMission={missionId => dispatch({ type: 'selectMission', missionId })}
        onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
      />
    );
  } else if (state.section === 'activity') {
    stageBody = (
      <ActivityView
        catalog={catalog}
        state={state}
        refreshedAt={refreshedAt}
        refreshNote={refreshNote}
        onFilter={patch => {
          if (patch.activityAgent != null) dispatch({ type: 'activityAgent', activityAgent: patch.activityAgent });
          if (patch.activityWorkspace != null) dispatch({ type: 'activityWorkspace', activityWorkspace: patch.activityWorkspace });
          if (patch.activityAssignment != null) dispatch({ type: 'activityAssignment', activityAssignment: patch.activityAssignment });
          if (patch.activityCategory != null) dispatch({ type: 'activityCategory', activityCategory: patch.activityCategory });
        }}
        onRefresh={refresh}
        onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
      />
    );
  } else if (state.section === 'needs') {
    stageBody = (
      <NeedsView
        catalog={catalog}
        incidents={incidents}
        onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
        onSelectMission={missionId => dispatch({ type: 'selectMission', missionId })}
      />
    );
  } else {
    stageBody = <EconomicsView catalog={catalog} focus={state.economicsFocus} onFocus={economicsFocus => dispatch({ type: 'economics', economicsFocus })} />;
  }

  const matchCount = shown.filter(agent => {
    const needle = state.query.trim().toLowerCase();
    if (!needle) return true;
    return `${agent.name} ${agent.specialization}`.toLowerCase().includes(needle);
  }).length;

  return (
    <div className={state.railExpanded ? 'lv lv-rail-open' : 'lv'}>
      <a className="lv-skip" href="#lv-stage">Skip to workspace</a>
      <nav className="lv-rail" aria-label="Living Headquarters">
        <a className="lv-logo" href="/app/workspace-lab" aria-label="AgentHQ">
          <span className="lv-logo-mark">H<span>Q</span></span>
          <span className="lv-logo-full">Agent<span>HQ</span></span>
        </a>
        <div className="lv-nav">
          {NAV.map(item => {
            const Icon = ICONS[item.id];
            const current = state.section === item.id;
            return (
              <button key={item.id} type="button" className="lv-nav-btn" aria-current={current ? 'page' : undefined} aria-label={item.id === 'needs' ? `Needs You, ${incidents.length} items` : item.label} onClick={() => go(item.id)}>
                <Icon size={18} strokeWidth={1.7} />
                <span className="lv-nav-label">{item.label}</span>
                {item.id === 'needs' && incidents.length > 0 ? <i className="lv-dot" /> : null}
                <span className="lv-tip" aria-hidden="true">{item.label}</span>
              </button>
            );
          })}
        </div>
        <div className="lv-rail-foot">
          <button type="button" className="lv-nav-btn" aria-current={state.section === 'settings' ? 'page' : undefined} aria-label="Settings" onClick={() => go('settings')}>
            <Settings size={18} strokeWidth={1.7} />
            <span className="lv-nav-label">Settings</span>
            <span className="lv-tip" aria-hidden="true">Settings</span>
          </button>
          <button type="button" aria-label={state.railExpanded ? 'Collapse navigation' : 'Expand navigation'} aria-expanded={state.railExpanded} onClick={() => dispatch({ type: 'rail', railExpanded: !state.railExpanded })}>
            <PanelLeft size={18} strokeWidth={1.7} />
            <span className="lv-nav-label">{state.railExpanded ? 'Collapse' : 'Expand'}</span>
            <span className="lv-tip" aria-hidden="true">{state.railExpanded ? 'Collapse navigation' : 'Expand navigation'}</span>
          </button>
        </div>
      </nav>
      <div className="lv-sample">
        <strong>Sample</strong>
        <span>Northwind & Co is an illustration. Nothing here is read from or written to your account.</span>
        <div className="lv-sample-controls">
          <label>Roster
            <select aria-label="Sample roster" value={state.roster} onChange={event => dispatch({ type: 'roster', roster: event.target.value as RosterSize })}>
              {ROSTERS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label>Stage
            <select aria-label="Prototype stage" value={state.stage} onChange={event => dispatch({ type: 'stage', stage: event.target.value as StageState })}>
              <option value="ready">Ready</option>
              <option value="loading">Loading</option>
              <option value="error">Error</option>
              <option value="offline">Offline</option>
            </select>
          </label>
          <a className="lv-leave" href="/app">Leave sample</a>
        </div>
      </div>
      <div className="lv-context">
        <div className="lv-org" title="Organization switching is not available">
          <strong>{SAMPLE_ORG}</strong>
          <span>Organization switching is not available</span>
        </div>
        <label className="lv-field">Workspace
          <select aria-label="Workspace" value={state.workspaceId} onChange={event => dispatch({ type: 'workspace', workspaceId: event.target.value })}>
            <option value="all">All workspaces</option>
            {catalog.workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
          </select>
        </label>
        {floorSection && state.stage === 'ready' && !rosterEmpty ? (
          <>
            <label className="lv-field">Showing
              <select aria-label="Connection filter" value={state.connection} onChange={event => dispatch({ type: 'connection', connection: event.target.value as LivingState['connection'] })}>
                <option value="all">All agents</option>
                <option value="connected">Connected</option>
                <option value="attention">Needs attention</option>
              </select>
            </label>
            <div className="lv-modes" role="group" aria-label="Workforce presentation">
              <button type="button" aria-pressed={!state.listMode} onClick={() => dispatch({ type: 'listMode', listMode: false })}>Map</button>
              <button type="button" aria-pressed={state.listMode} onClick={() => dispatch({ type: 'listMode', listMode: true })}>List</button>
            </div>
          </>
        ) : null}
        {floorSection ? (
          <label className="lv-search">
            <Search size={14} />
            <input ref={searchRef} type="search" value={state.query} placeholder="Find an agent" aria-label="Find an agent" onChange={event => dispatch({ type: 'query', query: event.target.value })} />
          </label>
        ) : null}
      </div>
      <div className="lv-stage" id="lv-stage">
        <div className="lv-stage-main">{stageBody}</div>
        {showInspector && selected ? (
          <aside className="lv-margin" aria-label="Agent inspector">
            <Inspector
              agent={selected}
              catalog={catalog}
              onClose={() => dispatch({ type: 'clearSelection' })}
              onStop={assignment => {
                dispatch({ type: 'stop', id: assignment.id, status: assignment.status, agentId: selected.id, agentName: selected.name, title: assignment.title });
                setLive(`Stopped in Agent HQ. The runtime has not confirmed it.`);
              }}
              onOpenMission={missionId => dispatch({ type: 'selectMission', missionId })}
            />
          </aside>
        ) : null}
        {showAside ? (
          <aside className="lv-margin" aria-label="Headquarters reading">
            <HqAside
              catalog={catalog}
              incidents={incidents}
              onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
              onSelectMission={missionId => dispatch({ type: 'selectMission', missionId })}
              onOpenNeeds={() => go('needs')}
            />
          </aside>
        ) : null}
      </div>
      <form
        className="lv-command"
        hidden={!showCommand}
        onSubmit={event => {
          event.preventDefault();
          if (!selected || !title.trim()) return;
          queueFor(selected.id, selected.name, title);
          setTitle('');
        }}
      >
        <label className="lv-command-label">Assign
          <select aria-label="Agent for this assignment" value={state.agentId ?? ''} onChange={event => { if (event.target.value) dispatch({ type: 'selectAgent', agentId: event.target.value }); }}>
            <option value="">Choose an agent</option>
            {catalog.workspaces.map(workspace => (
              <optgroup key={workspace.id} label={workspace.name}>
                {catalog.agents.filter(agent => agent.workspaceId === workspace.id).map(agent => (
                  <option key={agent.id} value={agent.id}>{agent.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <input value={title} onChange={event => setTitle(event.target.value)} placeholder="What should this agent do?" aria-label="Assignment" />
        <button type="submit" className="lv-primary" disabled={!selected || !title.trim()}>Queue assignment</button>
        <p>Queues in this prototype only. Status will read Waiting for agent. Not sent to a runtime.</p>
      </form>
      <p className="lv-sr" aria-live="polite">{live}{state.query.trim() && floorSection ? ` ${matchCount} agents match.` : ''}</p>
    </div>
  );
}
