'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LAYOUT,
  activeAssignment,
  agentMatches,
  agentOrigin,
  assignmentsFor,
  attentionReason,
  clusterSummary,
  fitCamera,
  frameSize,
  openingCamera,
  layoutFloor,
  mapEdges,
  zoomAt,
  type Camera,
  type FloorScope,
  type FrameLayout,
  type SampleCatalog,
} from '@/lib/commandCenter/model';
import { ConnectionText, HumanMark, Mark } from '@/components/command/ui';

export function WorkforceMap({
  catalog,
  scope,
  query,
  selectedAgentId,
  selectedHumanId,
  selectedHandoffId,
  expandedDepartmentIds,
  onSelectAgent,
  onSelectHuman,
  onSelectHandoff,
  onExpand,
  onCollapse,
  onFocusDepartment,
}: {
  catalog: SampleCatalog;
  scope: FloorScope;
  query: string;
  selectedAgentId: string | null;
  selectedHumanId: string | null;
  selectedHandoffId: string | null;
  expandedDepartmentIds: readonly string[];
  onSelectAgent: (agentId: string) => void;
  onSelectHuman: (humanId: string) => void;
  onSelectHandoff: (handoffId: string) => void;
  onExpand: (departmentId: string) => void;
  onCollapse: (departmentId: string) => void;
  onFocusDepartment: (departmentId: string) => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [camera, setCamera] = useState<Camera>({ x: 48, y: 48, scale: 0.8 });
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const scopeKey = scope.departments.map(department => department.id).join('|');

  const forceOpenDepartmentIds = useMemo(() => {
    if (!query.trim()) return [];
    const ids = new Set<string>();
    for (const agent of scope.agents) {
      const department = scope.departments.find(item => item.id === agent.departmentId);
      const assignment = activeAssignment(assignmentsFor(scope.assignments, agent.id));
      if (agentMatches(agent, query, assignment?.title ?? '', department?.name ?? '')) ids.add(agent.departmentId);
    }
    return [...ids];
  }, [query, scope]);

  const frames = useMemo(
    () => layoutFloor({ scope, scale: camera.scale, expandedDepartmentIds, forceOpenDepartmentIds }),
    [scope, camera.scale, expandedDepartmentIds, forceOpenDepartmentIds],
  );
  const edges = useMemo(() => mapEdges(frames, scope, catalog), [frames, scope, catalog]);
  const world = frames.reduce(
    (box, frame) => ({ w: Math.max(box.w, frame.x + frame.w + 120), h: Math.max(box.h, frame.y + frame.h + 120) }),
    { w: 960, h: 640 },
  );

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const fittedFor = { current: '' };
    const apply = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      setViewport({ w: rect.width, h: rect.height });
      if (fittedFor.current === scopeKey) return;
      fittedFor.current = scopeKey;
      const nextFrames = layoutFloor({
        scope: scopeRef.current,
        scale: 1,
        expandedDepartmentIds: [],
        forceOpenDepartmentIds: [],
      });
      setCamera(openingCamera(nextFrames, { w: rect.width, h: rect.height }));
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(node);
    return () => observer.disconnect();
  }, [scopeKey]);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const factor = event.deltaY > 0 ? 0.92 : 1.08;
      setCamera(current => zoomAt(current, event.clientX - rect.left, event.clientY - rect.top, current.scale * factor));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('[data-interactive]')) return;
    drag.current = { x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const origin = drag.current;
    setCamera(current => ({
      scale: current.scale,
      x: origin.cx + event.clientX - origin.x,
      y: origin.cy + event.clientY - origin.y,
    }));
  }

  function endDrag() {
    drag.current = null;
    setDragging(false);
  }

  function fit() {
    const node = viewportRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    setCamera(fitCamera(frames, { w: rect.width, h: rect.height }));
  }

  function openCluster(frame: FrameLayout) {
    onExpand(frame.department.id);
    const node = viewportRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const opened = frameSize(frame.agents.length, false);
    let next = fitCamera([{ x: frame.x, y: frame.y, w: opened.w, h: opened.h }], { w: rect.width, h: rect.height }, 56);
    if (next.scale < 0.66) next = zoomAt(next, rect.width / 2, rect.height / 2, 0.78);
    setCamera(next);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const step = 56;
    if (event.key === 'ArrowLeft') setCamera(current => ({ ...current, x: current.x + step }));
    if (event.key === 'ArrowRight') setCamera(current => ({ ...current, x: current.x - step }));
    if (event.key === 'ArrowUp') setCamera(current => ({ ...current, y: current.y + step }));
    if (event.key === 'ArrowDown') setCamera(current => ({ ...current, y: current.y - step }));
    if (event.key === '+' || event.key === '=') setCamera(current => zoomAt(current, viewport.w / 2, viewport.h / 2, current.scale * 1.1));
    if (event.key === '-' || event.key === '_') setCamera(current => zoomAt(current, viewport.w / 2, viewport.h / 2, current.scale / 1.1));
    if (event.key === '0') fit();
  }

  if (frames.length === 0) {
    return (
      <div className="cc-empty-lens">
        <h1>No departments in this view</h1>
        <p>The sample has no department for this organization and workspace.</p>
      </div>
    );
  }

  const scale = Math.min(168 / world.w, 104 / world.h);
  const view = {
    x: -camera.x / camera.scale,
    y: -camera.y / camera.scale,
    w: viewport.w / camera.scale,
    h: viewport.h / camera.scale,
  };

  return (
    <div className="cc-map">
      <div className="cc-map-bar">
        <div className="cc-map-hud">
          <h1>Workforce map</h1>
          <p>
            {scope.organization?.name ?? 'Sample'} · {scope.agents.length} sample agents
            {query.trim() ? ` · ${forceOpenDepartmentIds.length === 0 ? 'No matches' : 'Matches stay lit'}` : ''}
            {' · '}Drag to pan. Scroll to zoom. Only labeled sample links are drawn.
          </p>
        </div>
        <div className="cc-zoom" role="group" aria-label="Map zoom">
          <button type="button" onClick={() => setCamera(current => zoomAt(current, viewport.w / 2, viewport.h / 2, current.scale / 1.1))} aria-label="Zoom out">−</button>
          <span aria-live="polite">{Math.round(camera.scale * 100)}%</span>
          <button type="button" onClick={() => setCamera(current => zoomAt(current, viewport.w / 2, viewport.h / 2, current.scale * 1.1))} aria-label="Zoom in">+</button>
          <button type="button" onClick={fit}>Fit</button>
        </div>
      </div>
      <div
        ref={viewportRef}
        className={dragging ? 'cc-viewport is-dragging' : 'cc-viewport'}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
        aria-label="Workforce map. Drag to pan. When the canvas is focused, arrow keys pan and plus or minus zoom."
      >
        <div
          className="cc-world"
          style={{ width: world.w, height: world.h, transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})` }}
        >
          <svg className="cc-edges" width={world.w} height={world.h} aria-hidden="true">
            {edges.filter(edge => edge.kind === 'handoff').map(edge => {
              const path = `M ${edge.x1} ${edge.y1} H ${(edge.x1 + edge.x2) / 2} V ${edge.y2} H ${edge.x2}`;
              const active = edge.handoffId && edge.handoffId === selectedHandoffId;
              return (
                <path key={edge.id} d={path} className={active ? 'cc-edge-handoff is-active' : 'cc-edge-handoff'}>
                  <title>{edge.detail}</title>
                </path>
              );
            })}
          </svg>
          {frames.map(frame => frame.collapsed ? (
            <button
              key={frame.department.id}
              type="button"
              data-interactive
              className="cc-frame cc-cluster"
              style={{ left: frame.x, top: frame.y, width: frame.w, height: frame.h }}
              onClick={() => openCluster(frame)}
            >
              <ClusterBody frame={frame} assignments={scope.assignments} />
            </button>
          ) : (
            <DepartmentFrame
              key={frame.department.id}
              frame={frame}
              scope={scope}
              query={query}
              canFocus={scope.departments.length > 1}
              selectedAgentId={selectedAgentId}
              selectedHumanId={selectedHumanId}
              onSelectAgent={onSelectAgent}
              onSelectHuman={onSelectHuman}
              onCollapse={onCollapse}
              onFocusDepartment={onFocusDepartment}
            />
          ))}
          {edges.filter(edge => edge.kind === 'handoff' && edge.handoffId).map(edge => (
            <button
              key={edge.id}
              type="button"
              data-interactive
              className={edge.handoffId === selectedHandoffId ? 'cc-handoff-tag is-selected' : 'cc-handoff-tag'}
              style={{ left: edge.labelX - 40, top: edge.labelY - 12 }}
              aria-label={edge.detail}
              onClick={() => edge.handoffId && onSelectHandoff(edge.handoffId)}
            >
              Handoff
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="cc-minimap"
        tabIndex={-1}
        aria-hidden="true"
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          const wx = (event.clientX - rect.left) / scale;
          const wy = (event.clientY - rect.top) / scale;
          setCamera(current => ({
            ...current,
            x: viewport.w / 2 - wx * current.scale,
            y: viewport.h / 2 - wy * current.scale,
          }));
        }}
      >
        <svg width={168} height={104} viewBox={`0 0 ${world.w} ${world.h}`}>
          {frames.map(frame => (
            <rect key={frame.department.id} x={frame.x} y={frame.y} width={frame.w} height={frame.h} className="cc-mini-frame" />
          ))}
          <rect x={view.x} y={view.y} width={view.w} height={view.h} className="cc-mini-view" />
        </svg>
      </button>
      <ul className="cc-sr">
        {edges.map(edge => <li key={edge.id}>{edge.detail}</li>)}
      </ul>
    </div>
  );
}

function ClusterBody({
  frame,
  assignments,
}: {
  frame: FrameLayout;
  assignments: FloorScope['assignments'];
}) {
  const summary = clusterSummary(frame.agents, assignments);
  return (
    <>
      <p className="cc-kicker">{frame.workspaceName} · Sample cluster</p>
      <strong>{frame.department.name}</strong>
      <span>{summary.total} agents grouped</span>
      <span>{summary.connected} connected · {summary.expired} heartbeat expired · {summary.offline} no heartbeat</span>
      <span>{summary.attention === 1 ? '1 needs attention' : `${summary.attention} need attention`}</span>
      <span>{frame.supervisor ? `Supervisor · ${frame.supervisor.name}` : 'No supervisor in the sample'}</span>
      <em>Open department</em>
    </>
  );
}

function DepartmentFrame({
  frame,
  scope,
  query,
  canFocus,
  selectedAgentId,
  selectedHumanId,
  onSelectAgent,
  onSelectHuman,
  onCollapse,
  onFocusDepartment,
}: {
  frame: FrameLayout;
  scope: FloorScope;
  query: string;
  canFocus: boolean;
  selectedAgentId: string | null;
  selectedHumanId: string | null;
  onSelectAgent: (agentId: string) => void;
  onSelectHuman: (humanId: string) => void;
  onCollapse: (departmentId: string) => void;
  onFocusDepartment: (departmentId: string) => void;
}) {
  const supervise = scope.relationships.some(item => item.kind === 'supervises' && item.fromId === frame.department.supervisorId && frame.agents.some(agent => agent.id === item.toId));
  const active = frame.agents.some(agent => agent.id === selectedAgentId) || frame.department.supervisorId === selectedHumanId;
  return (
    <section
      className={active ? 'cc-frame is-active' : 'cc-frame'}
      style={{ left: frame.x, top: frame.y, width: frame.w, height: frame.h }}
      aria-label={`${frame.department.name}, ${frame.workspaceName}`}
    >
      <header className="cc-frame-head">
        <div>
          <p className="cc-kicker">{frame.workspaceName} · Sample</p>
          <h2>{frame.department.name}</h2>
        </div>
        <div className="cc-frame-actions">
          {frame.agents.length >= 10 ? (
            <button type="button" data-interactive onClick={() => onCollapse(frame.department.id)}>Group</button>
          ) : null}
          {canFocus ? (
            <button type="button" data-interactive onClick={() => onFocusDepartment(frame.department.id)}>Focus</button>
          ) : null}
        </div>
      </header>
      {frame.supervisor ? (
        <button
          type="button"
          data-interactive
          className={selectedHumanId === frame.supervisor.id ? 'cc-supervisor is-selected' : 'cc-supervisor'}
          style={{ left: LAYOUT.supervisorX, top: LAYOUT.supervisorY, width: LAYOUT.supervisorW, height: LAYOUT.supervisorH }}
          onClick={() => onSelectHuman(frame.supervisor!.id)}
        >
          <HumanMark name={frame.supervisor.name} />
          <span>
            <strong>{frame.supervisor.name}</strong>
            <em>Supervisor · {frame.supervisor.title}</em>
          </span>
        </button>
      ) : null}
      {frame.agents.map((agent, index) => {
        const origin = agentOrigin(index, frame.agents.length);
        const assignment = activeAssignment(assignmentsFor(scope.assignments, agent.id));
        const attention = attentionReason(agent, scope.assignments);
        const match = agentMatches(agent, query, assignment?.title ?? '', frame.department.name);
        const selected = agent.id === selectedAgentId;
        return (
          <button
            key={agent.id}
            type="button"
            data-interactive
            className={selected ? 'cc-node is-selected' : match ? 'cc-node' : 'cc-node is-dim'}
            style={{ left: origin.x, top: origin.y, width: LAYOUT.nodeW, height: LAYOUT.nodeH }}
            aria-pressed={selected}
            tabIndex={query.trim() && !match ? -1 : 0}
            onClick={() => onSelectAgent(agent.id)}
          >
            <span className="cc-node-top">
              <Mark name={agent.name} gradKey={agent.gradKey} />
              <span>
                <strong>{agent.name}</strong>
                <em>{agent.specialization}</em>
              </span>
            </span>
            <span className="cc-node-line">
              <ConnectionText connection={agent.connection} />
              {scope.relationships.some(item => item.kind === 'supervises' && item.toId === agent.id) ? <span className="cc-supervised">Supervised</span> : <span className="cc-sr">No supervision record</span>}
            </span>
            <span className="cc-node-runtime">{agent.runtime}</span>
            <span className="cc-node-task">{assignment ? assignment.title : 'No current assignment'}</span>
            {attention ? <span className="cc-attention">{attention}</span> : <span className="cc-sr">No attention flag</span>}
          </button>
        );
      })}
      <p className="cc-frame-foot">{supervise ? 'Sample relationships · supervises' : 'No per-agent relationships in the sample'}</p>
    </section>
  );
}
