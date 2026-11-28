'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Locate, Minus, Plus } from 'lucide-react';
import {
  currentAssignment,
  fitCamera,
  handoffAnchors,
  matchesQuery,
  zoomAt,
  type Agent,
  type Assignment,
  type Camera,
  type Handoff,
  type Placement,
} from '@/lib/living/model';
import { STATUS_LABEL } from '@/lib/living/model';
import { Mark, Pip, PRESENCE_LABEL } from './ui';

export function Floor({
  agents,
  assignments,
  placement,
  handoffs,
  workspaces,
  query,
  selectedAgentId,
  listMode,
  onSelectAgent,
}: {
  agents: readonly Agent[];
  assignments: readonly Assignment[];
  placement: Placement;
  handoffs: readonly Handoff[];
  workspaces: readonly { id: string; name: string }[];
  query: string;
  selectedAgentId: string | null;
  listMode: boolean;
  onSelectAgent: (agentId: string) => void;
}) {
  const byId = useMemo(() => new Map(agents.map(agent => [agent.id, agent])), [agents]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState<Camera>({ x: 40, y: 40, scale: 1 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const signature = `${placement.density}:${placement.stations.map(item => item.id).join('|')}`;

  useEffect(() => {
    const node = viewportRef.current;
    if (!node || listMode) return;
    const fit = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      setCamera(fitCamera(placement.world, { w: rect.width, h: rect.height }));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [signature, listMode, placement.world]);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node || listMode) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      const factor = event.deltaY > 0 ? 0.92 : 1.08;
      setCamera(current => zoomAt(current, event.clientX - rect.left, event.clientY - rect.top, current.scale * factor));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [listMode, signature]);

  function moveSelection(key: string) {
    const ids = placement.stations.map(item => item.id).filter(id => {
      const agent = byId.get(id);
      return agent ? matchesQuery(agent, assignments, query) : false;
    });
    if (ids.length === 0) return;
    const index = Math.max(0, ids.indexOf(selectedAgentId ?? ''));
    if (key === 'Home') onSelectAgent(ids[0]);
    else if (key === 'End') onSelectAgent(ids[ids.length - 1]);
    else if (key === 'ArrowRight' || key === 'ArrowDown') onSelectAgent(ids[(index + 1) % ids.length]);
    else if (key === 'ArrowLeft' || key === 'ArrowUp') onSelectAgent(ids[(index - 1 + ids.length) % ids.length]);
  }

  if (listMode) {
    const groups = workspaces
      .map(workspace => ({ workspace, members: agents.filter(agent => agent.workspaceId === workspace.id) }))
      .filter(group => group.members.length > 0);
    const matched = agents.filter(agent => matchesQuery(agent, assignments, query)).length;
    return (
      <div className="lv-list" role="listbox" aria-label="Workforce list" onKeyDown={event => {
        if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
          event.preventDefault();
          moveSelection(event.key);
        }
      }}>
        <p className="lv-count">{query.trim() ? `${matched} of ${agents.length} agents match` : `${agents.length} agents`}</p>
        {groups.map(group => (
          <section key={group.workspace.id}>
            <h2>{group.workspace.name}</h2>
            {group.members.map(agent => {
              const assignment = currentAssignment(assignments, agent.id);
              const dim = !matchesQuery(agent, assignments, query);
              return (
                <button
                  key={agent.id}
                  type="button"
                  role="option"
                  className="lv-row"
                  data-dim={dim ? 'true' : 'false'}
                  aria-selected={selectedAgentId === agent.id}
                  onClick={() => onSelectAgent(agent.id)}
                >
                  <Mark name={agent.name} gradKey={agent.gradKey} size={32} />
                  <span>
                    <strong>{agent.name}</strong>
                    <span>{agent.specialization}</span>
                  </span>
                  <span className="lv-row-extra lv-presence"><Pip connection={agent.connection} />{PRESENCE_LABEL[agent.connection]}</span>
                  <span className="lv-row-extra">{assignment ? `${assignment.title} · ${STATUS_LABEL[assignment.status]}` : 'No assignment'}</span>
                </button>
              );
            })}
          </section>
        ))}
        {matched === 0 ? <p className="lv-note">No agent matches.</p> : null}
      </div>
    );
  }

  const edges = handoffs.flatMap(handoff => {
    const line = handoffAnchors(placement, handoff);
    return line ? [{ handoff, line }] : [];
  });

  function zoomBy(factor: number) {
    const node = viewportRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    setCamera(current => zoomAt(current, rect.width / 2, rect.height / 2, current.scale * factor));
  }

  return (
    <div
      ref={viewportRef}
      className={`lv-floor lv-density-${placement.density}`}
      role="listbox"
      aria-label="Workforce map"
      aria-activedescendant={selectedAgentId ? `station-${selectedAgentId}` : undefined}
      tabIndex={0}
      onKeyDown={event => {
        if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
          event.preventDefault();
          moveSelection(event.key);
        }
      }}
      onPointerDown={event => {
        if ((event.target as HTMLElement).closest('button')) return;
        drag.current = { x: event.clientX, y: event.clientY, cx: camera.x, cy: camera.y };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (!drag.current) return;
        setCamera(current => ({
          ...current,
          x: drag.current!.cx + event.clientX - drag.current!.x,
          y: drag.current!.cy + event.clientY - drag.current!.y,
        }));
      }}
      onPointerUp={() => { drag.current = null; }}
    >
      <div className="lv-world" style={{ width: placement.world.w, height: placement.world.h, transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})` }}>
        <svg className="lv-edges" width={placement.world.w} height={placement.world.h} aria-hidden="true">
          {edges.map(edge => (
            <line key={edge.handoff.id} x1={edge.line.x1} y1={edge.line.y1} x2={edge.line.x2} y2={edge.line.y2} />
          ))}
        </svg>
        {placement.labels.map(label => (
          <p key={label.id} className="lv-band" style={{ left: label.x, top: label.y }}>
            {label.name}<b>{label.count}</b>
          </p>
        ))}
        {edges.map(edge => (
          <button
            key={`${edge.handoff.id}-label`}
            type="button"
            className="lv-handoff"
            style={{ left: (edge.line.x1 + edge.line.x2) / 2, top: (edge.line.y1 + edge.line.y2) / 2 }}
            onClick={() => onSelectAgent(edge.handoff.toAgentId)}
          >
            Sample handoff
          </button>
        ))}
        {placement.stations.map(station => {
          const agent = byId.get(station.id);
          if (!agent) return null;
          const assignment = currentAssignment(assignments, agent.id);
          const dim = !matchesQuery(agent, assignments, query);
          const compact = placement.density === 'compact' || placement.density === 'micro';
          return (
            <button
              key={agent.id}
              id={`station-${agent.id}`}
              type="button"
              role="option"
              className="lv-station"
              style={{ left: station.x, top: station.y, width: station.w, height: station.h }}
              aria-selected={selectedAgentId === agent.id}
              aria-label={`${agent.name}, ${agent.specialization}, ${PRESENCE_LABEL[agent.connection]}${assignment ? `, ${assignment.title}` : ''}${dim ? ', hidden by search' : ''}`}
              data-dim={dim ? 'true' : 'false'}
              onClick={() => onSelectAgent(agent.id)}
            >
              <Mark name={agent.name} gradKey={agent.gradKey} size={placement.mark} />
              <strong>{agent.name}</strong>
              {placement.density === 'micro' ? null : <em>{agent.specialization}</em>}
              {compact && placement.density === 'micro' ? null : (
                <small className="lv-presence"><Pip connection={agent.connection} />{PRESENCE_LABEL[agent.connection]}</small>
              )}
              {placement.density === 'spread' || placement.density === 'solo' ? (
                <small>{assignment ? assignment.title : 'No assignment'}</small>
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="lv-zoom" role="group" aria-label="Map zoom">
        <button type="button" className="lv-icon" aria-label="Zoom out" onClick={() => zoomBy(0.9)}><Minus size={15} /></button>
        <button type="button" className="lv-icon" aria-label="Zoom in" onClick={() => zoomBy(1.1)}><Plus size={15} /></button>
        <button type="button" className="lv-icon" aria-label="Fit the workforce" onClick={() => {
          const node = viewportRef.current;
          if (!node) return;
          const rect = node.getBoundingClientRect();
          setCamera(fitCamera(placement.world, { w: rect.width, h: rect.height }));
        }}><Locate size={15} /></button>
      </div>
      <p className="lv-hint">{agents.length > 40 ? 'Many stations. The list keeps every name readable. ' : ''}Drag to move. Scroll to zoom. Grouped by workspace.</p>
    </div>
  );
}
