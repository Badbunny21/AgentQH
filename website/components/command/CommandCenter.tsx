'use client';

import { useEffect, useMemo, useReducer, useRef } from 'react';
import {
  activeAssignment,
  agentMatches,
  assignmentsFor,
  floorScope,
  initialCenterState,
  mergeCatalog,
  reduceCenter,
  type CenterAction,
} from '@/lib/commandCenter/model';
import { PERSPECTIVES, SAMPLE } from '@/lib/commandCenter/sample';
import { AgentList } from '@/components/command/AgentList';
import { CommandBar } from '@/components/command/CommandBar';
import { Inspector } from '@/components/command/Inspector';
import { IntelligenceBrief } from '@/components/command/IntelligenceBrief';
import { LiveOperations } from '@/components/command/LiveOperations';
import { WorkforceMap } from '@/components/command/WorkforceMap';
import './command.css';

export function CommandCenter() {
  const [state, dispatch] = useReducer(
    (current: typeof initialCenterState, action: CenterAction) => reduceCenter(current, action, SAMPLE),
    initialCenterState,
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const catalog = useMemo(
    () => mergeCatalog(SAMPLE, state.localAssignments, state.localEvents),
    [state.localAssignments, state.localEvents],
  );
  const scope = useMemo(
    () => floorScope(catalog, state),
    [catalog, state],
  );
  const organizationWorkspaces = SAMPLE.workspaces.filter(workspace => workspace.organizationId === state.organizationId);
  const departmentOptions = SAMPLE.departments
    .filter(department => organizationWorkspaces.some(workspace => workspace.id === department.workspaceId))
    .filter(department => state.workspaceId === 'all' || department.workspaceId === state.workspaceId)
    .sort((a, b) => a.order - b.order);
  const matchCount = scope.agents.filter(agent => {
    const department = scope.departments.find(item => item.id === agent.departmentId);
    const assignment = activeAssignment(assignmentsFor(scope.assignments, agent.id));
    return agentMatches(agent, state.query, assignment?.title ?? '', department?.name ?? '');
  }).length;
  const inspectorOpen = Boolean(state.agentId || state.humanId);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      if (event.key === 'Escape') {
        dispatch({ type: 'clearSelection' });
        return;
      }
      if (typing) return;
      if (event.key === '1') dispatch({ type: 'perspective', perspective: 'map' });
      if (event.key === '2') dispatch({ type: 'perspective', perspective: 'operations' });
      if (event.key === '3') dispatch({ type: 'perspective', perspective: 'intelligence' });
      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key.toLowerCase() === 'l') dispatch({ type: 'listMode', listMode: !state.listMode });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.listMode]);

  return (
    <div className="cc">
      <a className="cc-skip" href="#workspace-stage">Skip to workspace</a>
      <header className="cc-top">
        <div className="cc-rail">
          <a className="cc-logo" href="/">Agent<span>HQ</span></a>
          <div className="cc-perspectives" role="tablist" aria-label="Workspace perspective">
            {PERSPECTIVES.map(item => (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={state.perspective === item.id}
                aria-controls="workspace-stage"
                onClick={() => dispatch({ type: 'perspective', perspective: item.id })}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="cc-search">
            <span className="cc-sr">Search agents</span>
            <input
              ref={searchRef}
              value={state.query}
              onChange={event => dispatch({ type: 'query', query: event.target.value })}
              placeholder="Search the sample roster"
              aria-label="Search the sample roster"
            />
          </label>
        </div>
        <div className="cc-context">
          <label>
            <span>Organization</span>
            <select value={state.organizationId} onChange={event => dispatch({ type: 'organization', organizationId: event.target.value })}>
              {SAMPLE.organizations.map(organization => (
                <option key={organization.id} value={organization.id}>{organization.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Workspace</span>
            <select value={state.workspaceId} onChange={event => dispatch({ type: 'workspace', workspaceId: event.target.value })}>
              <option value="all">All workspaces</option>
              {organizationWorkspaces.map(workspace => (
                <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Department</span>
            <select
              value={departmentOptions.some(item => item.id === state.departmentId) ? state.departmentId : 'all'}
              onChange={event => dispatch({ type: 'department', departmentId: event.target.value })}
            >
              <option value="all">All departments</option>
              {departmentOptions.map(department => (
                <option key={department.id} value={department.id}>{department.name}</option>
              ))}
            </select>
          </label>
          {state.perspective === 'map' ? (
            <div className="cc-modes" role="group" aria-label="Map presentation">
              <button type="button" aria-pressed={!state.listMode} onClick={() => dispatch({ type: 'listMode', listMode: false })}>Map</button>
              <button type="button" aria-pressed={state.listMode} onClick={() => dispatch({ type: 'listMode', listMode: true })}>List</button>
            </div>
          ) : null}
          <p className="cc-banner">
            <strong>Sample data</strong>
            <span>Development prototype. Not your account. Not a live runtime.</span>
          </p>
          <label className="cc-preview-state">
            <span>Preview inspector</span>
            <select
              value={state.inspectorPreview}
              disabled={!inspectorOpen}
              onChange={event => dispatch({ type: 'inspectorPreview', inspectorPreview: event.target.value as typeof state.inspectorPreview })}
            >
              <option value="ready">Ready</option>
              <option value="loading">Loading</option>
              <option value="error">Error</option>
            </select>
          </label>
        </div>
      </header>
      <p className="cc-sr" aria-live="polite">{state.query.trim() ? `${matchCount} sample agents match` : ''}</p>
      <div className={inspectorOpen ? 'cc-stage' : 'cc-stage cc-stage-closed'} id="workspace-stage" role="tabpanel" aria-labelledby={`tab-${state.perspective}`}>
        <div className="cc-lens">
          {state.perspective === 'map' && !state.listMode ? (
            <WorkforceMap
              catalog={catalog}
              scope={scope}
              query={state.query}
              selectedAgentId={state.agentId}
              selectedHumanId={state.humanId}
              selectedHandoffId={state.handoffId}
              expandedDepartmentIds={state.expandedDepartmentIds}
              onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
              onSelectHuman={humanId => dispatch({ type: 'selectHuman', humanId })}
              onSelectHandoff={handoffId => dispatch({ type: 'selectHandoff', handoffId })}
              onExpand={departmentId => dispatch({ type: 'expandDepartment', departmentId })}
              onCollapse={departmentId => dispatch({ type: 'collapseDepartment', departmentId })}
              onFocusDepartment={departmentId => dispatch({ type: 'department', departmentId })}
            />
          ) : null}
          {state.perspective === 'map' && state.listMode ? (
            <AgentList
              scope={scope}
              query={state.query}
              selectedAgentId={state.agentId}
              onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
              onSelectHuman={humanId => dispatch({ type: 'selectHuman', humanId })}
            />
          ) : null}
          {state.perspective === 'operations' ? (
            <LiveOperations
              scope={scope}
              lens={state.opsLens}
              selectedAgentId={state.agentId}
              onLens={opsLens => dispatch({ type: 'opsLens', opsLens })}
              onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
              onSelectHandoff={handoffId => dispatch({ type: 'selectHandoff', handoffId })}
            />
          ) : null}
          {state.perspective === 'intelligence' ? (
            <IntelligenceBrief
              scope={scope}
              measureId={state.measureId}
              onMeasure={measureId => dispatch({ type: 'measure', measureId })}
            />
          ) : null}
        </div>
        {inspectorOpen ? (
          <Inspector
            scope={scope}
            agentId={state.agentId}
            humanId={state.humanId}
            handoffId={state.handoffId}
            preview={state.inspectorPreview}
            onClose={() => dispatch({ type: 'clearSelection' })}
            onSelectAgent={agentId => dispatch({ type: 'selectAgent', agentId })}
            onRetry={() => dispatch({ type: 'inspectorPreview', inspectorPreview: 'ready' })}
          />
        ) : null}
      </div>
      <CommandBar
        agents={scope.agents}
        mode={state.commandMode}
        selectedAgentId={state.agentId}
        onMode={commandMode => dispatch({ type: 'commandMode', commandMode })}
        onQueue={input => dispatch({ type: 'queueAssignment', ...input })}
      />
    </div>
  );
}
