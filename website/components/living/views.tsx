'use client';

import {
  EVENT_LABEL,
  EXAMPLE_ASSIGNMENT,
  EXAMPLE_TOKENS,
  INCIDENT_LABEL,
  SAMPLE_CLOCK,
  STATUS_LABEL,
  activeMissions,
  assignmentsForMission,
  collaboration,
  exampleAllocation,
  filteredEvents,
  exampleMonthly,
  missionStatus,
  money,
  sampleVolume,
  sumExamples,
  workspaceName,
  type Agent,
  type Catalog,
  type EconomicsFocus,
  type Incident,
  type LivingState,
} from '@/lib/living/model';
import { Mark, Pip, PRESENCE_LABEL } from './ui';

const ECONOMICS: { id: EconomicsFocus; label: string }[] = [
  { id: 'operating', label: 'Operating expenses' },
  { id: 'per-agent', label: 'Cost per agent' },
  { id: 'per-assignment', label: 'Cost per assignment' },
  { id: 'usage', label: 'Usage' },
  { id: 'volume', label: 'Successful tasks' },
  { id: 'reliability', label: 'Reliability' },
  { id: 'allocation', label: 'Workspace allocation' },
];

const CONNECT_STEPS = ['Runtime', 'Identity', 'Register', 'Credential', 'Install', 'Heartbeat', 'Confirm', 'First assignment'];

export function Onboarding({ onConnect, onExplore }: { onConnect: () => void; onExplore: () => void }) {
  return (
    <div className="lv-onboard">
      <div className="lv-onboard-inner">
        <p className="lv-kicker">Empty roster</p>
        <h1>Every workforce starts with one.</h1>
        <p className="lv-lede">Connect a specialized agent, or walk the sample headquarters before anything is linked to an account.</p>
        <div className="lv-onboard-actions">
          <button type="button" className="lv-primary" onClick={onConnect}>Connect your first agent</button>
          <button type="button" className="lv-quiet" onClick={onExplore}>Explore a sample workspace</button>
        </div>
        <ol className="lv-journey">
          <li><span>01</span><strong>Choose a runtime</strong><p>Start with Hermes, on the agent’s own machine.</p></li>
          <li><span>02</span><strong>Name the agent</strong><p>Give it an identity and the work it is for.</p></li>
          <li><span>03</span><strong>Confirm a heartbeat</strong><p>A saved record is not a connection.</p></li>
        </ol>
      </div>
    </div>
  );
}

export function EmptyRoster({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="lv-state">
      <div className="lv-state-card">
        <p className="lv-kicker">{title}</p>
        <h1>No agents in this roster.</h1>
        <p className="lv-lede">There is nothing to measure, assign, or review until an agent is on the floor.</p>
        <div className="lv-actions">
          <button type="button" className="lv-primary" onClick={onBack}>Back to the start</button>
        </div>
      </div>
    </div>
  );
}

export function HqAside({
  catalog,
  incidents,
  onSelectAgent,
  onSelectMission,
  onOpenNeeds,
}: {
  catalog: Catalog;
  incidents: Incident[];
  onSelectAgent: (agentId: string) => void;
  onSelectMission: (missionId: string) => void;
  onOpenNeeds: () => void;
}) {
  const missions = activeMissions(catalog).slice(0, 3);
  const recent = [...catalog.events].filter(event => event.source === 'runtime' && event.kind !== 'heartbeat').sort((a, b) => b.atSort - a.atSort).slice(0, 4);
  const agents = new Map(catalog.agents.map(agent => [agent.id, agent]));
  return (
    <div className="lv-aside">
      <section>
        <h2>Attention</h2>
        {incidents.length === 0 ? <p className="lv-note">Nothing is waiting on you.</p> : incidents.slice(0, 4).map(item => (
          <button key={item.id} type="button" className="lv-line" onClick={() => onSelectAgent(item.agentId)}>
            <strong>{item.title}</strong>
            <span>{INCIDENT_LABEL[item.kind]} · {agents.get(item.agentId)?.name}</span>
          </button>
        ))}
        {incidents.length > 4 ? <button type="button" className="lv-text" onClick={onOpenNeeds}>All {incidents.length}</button> : null}
      </section>
      <section>
        <h2>Active missions</h2>
        {missions.length === 0 ? <p className="lv-note">No open assignments.</p> : missions.map(mission => {
          const status = missionStatus(catalog.assignments, mission.id);
          return (
            <button key={mission.id} type="button" className="lv-line" onClick={() => onSelectMission(mission.id)}>
              <strong>{mission.title}</strong>
              <span>{status ? STATUS_LABEL[status] : 'No status'}</span>
            </button>
          );
        })}
      </section>
      <section>
        <h2>Recent execution</h2>
        <p className="lv-meta">Sample clock {SAMPLE_CLOCK}. Runtime reports only. Not a live stream.</p>
        {recent.map(event => (
          <button key={event.id} type="button" className="lv-line" onClick={() => onSelectAgent(event.agentId)}>
            <strong>{agents.get(event.agentId)?.name} · {EVENT_LABEL[event.kind]}</strong>
            <span>{event.at} · {event.message}</span>
          </button>
        ))}
      </section>
    </div>
  );
}

export function MissionsView({
  catalog,
  missionId,
  onSelectMission,
  onSelectAgent,
}: {
  catalog: Catalog;
  missionId: string | null;
  onSelectMission: (missionId: string) => void;
  onSelectAgent: (agentId: string) => void;
}) {
  const mission = catalog.missions.find(item => item.id === missionId) ?? catalog.missions[0] ?? null;
  const agents = new Map(catalog.agents.map(agent => [agent.id, agent]));
  return (
    <div className="lv-split">
      <div className="lv-index" role="tablist" aria-label="Missions">
        {catalog.missions.map(item => {
          const status = missionStatus(catalog.assignments, item.id);
          const names = assignmentsForMission(catalog.assignments, item.id).map(assignment => agents.get(assignment.agentId)?.name).filter(Boolean);
          return (
            <button key={item.id} type="button" aria-current={mission?.id === item.id ? 'true' : undefined} onClick={() => onSelectMission(item.id)}>
              <strong>{item.title}</strong>
              <span>{status ? STATUS_LABEL[status] : 'No assignments'} · {names.join(', ') || 'Unassigned'}</span>
            </button>
          );
        })}
        {catalog.missions.length === 0 ? <p className="lv-note">No missions in this roster.</p> : null}
      </div>
      <article className="lv-doc">
        {mission ? <MissionBody missionId={mission.id} catalog={catalog} onSelectAgent={onSelectAgent} /> : <h1>No mission selected</h1>}
      </article>
    </div>
  );
}

function MissionBody({ catalog, missionId, onSelectAgent }: { catalog: Catalog; missionId: string; onSelectAgent: (agentId: string) => void }) {
  const mission = catalog.missions.find(item => item.id === missionId);
  if (!mission) return null;
  const steps = assignmentsForMission(catalog.assignments, mission.id);
  const agents = new Map(catalog.agents.map(agent => [agent.id, agent]));
  const multi = collaboration(catalog.assignments, mission.id);
  return (
    <div className="lv-reading">
      <p className="lv-kicker">Mission · {workspaceName(catalog.workspaces, mission.workspaceId)}</p>
      <h1>{mission.title}</h1>
      <p className="lv-lede">{mission.objective}</p>
      {multi ? (
        <p className="lv-warn">Sample illustration. This mission names more than one assignment. Agent HQ stores one command per assignment. It does not decompose an objective or run the steps in order.</p>
      ) : (
        <p className="lv-note">One assignment, one agent. That is the command the product can queue today.</p>
      )}
      <div className="lv-seq">
        {steps.map((step, index) => {
          const agent = agents.get(step.agentId);
          const pip = step.status === 'failed' ? 'bad' : step.status === 'needs_review' || step.status === 'cancelled' ? 'wait' : '';
          return (
            <div className="lv-step" key={step.id}>
              <div className="lv-rail-col" aria-hidden="true">
                <i className={pip} />
                {index < steps.length - 1 ? <b /> : null}
              </div>
              <div className="lv-step-body">
                <button type="button" onClick={() => agent && onSelectAgent(agent.id)}>{agent?.name ?? 'Agent'}</button>
                <p>{step.title}</p>
                <p>{STATUS_LABEL[step.status]} · {step.at}{step.status === 'cancelled' ? ' · Runtime has not confirmed the stop' : ''}</p>
                {step.result ? <p>{step.result}</p> : null}
                {step.error ? <p>{step.error}</p> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ActivityView({
  catalog,
  state,
  refreshedAt,
  refreshNote,
  onFilter,
  onRefresh,
  onSelectAgent,
}: {
  catalog: Catalog;
  state: LivingState;
  refreshedAt: string | null;
  refreshNote: string;
  onFilter: (patch: Partial<Pick<LivingState, 'activityAgent' | 'activityWorkspace' | 'activityAssignment' | 'activityCategory'>>) => void;
  onRefresh: () => void;
  onSelectAgent: (agentId: string) => void;
}) {
  const events = filteredEvents(catalog, state);
  const eventAgentIds = new Set(catalog.events.map(event => event.agentId));
  const agents = new Map(catalog.agents.map(agent => [agent.id, agent]));
  return (
    <div className="lv-scroll">
      <div className="lv-reading">
        <p className="lv-kicker">Activity</p>
        <h1>Execution timeline</h1>
        <p className="lv-lede">Event times use the sample clock ({SAMPLE_CLOCK}). Mobile activity is a separate record from a runtime report.</p>
        <div className="lv-refresh">
          <span>{refreshedAt ? `Last refreshed ${refreshedAt}.` : 'Not refreshed yet.'} The current product reloads saved rows every 20 seconds. That refresh is not a live event stream. This prototype does not poll.</span>
          <button type="button" className="lv-quiet" onClick={onRefresh}>Refresh</button>
        </div>
        {refreshNote ? <p className="lv-note">{refreshNote}</p> : null}
        <div className="lv-filters">
          <label>Agent
            <select value={state.activityAgent} onChange={event => onFilter({ activityAgent: event.target.value })}>
              <option value="all">All agents</option>
              {catalog.agents.filter(agent => eventAgentIds.has(agent.id)).map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </select>
          </label>
          <label>Workspace
            <select value={state.activityWorkspace} onChange={event => onFilter({ activityWorkspace: event.target.value })}>
              <option value="all">All workspaces</option>
              {catalog.workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          <label>Assignment
            <select value={state.activityAssignment} onChange={event => onFilter({ activityAssignment: event.target.value })}>
              <option value="all">All assignments</option>
              {catalog.assignments.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <label>Category
            <select value={state.activityCategory} onChange={event => onFilter({ activityCategory: event.target.value as LivingState['activityCategory'] })}>
              <option value="all">All events</option>
              <option value="execution">Runtime execution</option>
              <option value="heartbeat">Heartbeats</option>
              <option value="review">Reviews</option>
              <option value="mobile">Mobile activity</option>
            </select>
          </label>
        </div>
        {events.length === 0 ? <p className="lv-note">No events match these filters.</p> : events.map(event => {
          const agent = agents.get(event.agentId);
          return (
            <article key={event.id} className="lv-time">
              <time dateTime={event.at}>{event.at}</time>
              {agent ? <Mark name={agent.name} gradKey={agent.gradKey} size={28} /> : <span />}
              <div>
                <button type="button" className="lv-text" onClick={() => agent && onSelectAgent(agent.id)}>{agent?.name ?? 'Agent'}</button>
                {' '}
                <strong>{EVENT_LABEL[event.kind]}</strong>
                <p className={event.source === 'mobile' ? 'lv-source mobile' : 'lv-source'}>{event.source === 'mobile' ? 'Mobile activity · not a runtime report' : 'Runtime report'}</p>
                <p>{event.message}</p>
                {event.assignmentId ? <p>Assignment · {catalog.assignments.find(item => item.id === event.assignmentId)?.title ?? event.assignmentId}</p> : null}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function NeedsView({
  catalog,
  incidents,
  onSelectAgent,
  onSelectMission,
}: {
  catalog: Catalog;
  incidents: Incident[];
  onSelectAgent: (agentId: string) => void;
  onSelectMission: (missionId: string) => void;
}) {
  const agents = new Map(catalog.agents.map(agent => [agent.id, agent]));
  const groups: Incident['kind'][] = ['failed', 'offline', 'expired', 'review', 'unverified'];
  return (
    <div className="lv-scroll">
      <div className="lv-reading">
        <p className="lv-kicker">Needs you</p>
        <h1>Decisions and incidents</h1>
        <p className="lv-lede">Open an item to inspect it. Agent HQ can show the next place to look. It does not enforce an approval, and it cannot reconnect an agent from this screen.</p>
        {incidents.length === 0 ? <p className="lv-note">Nothing in this roster needs you.</p> : groups.map(kind => {
          const items = incidents.filter(item => item.kind === kind);
          if (items.length === 0) return null;
          return (
            <section key={kind}>
              <h2 style={{ marginTop: 28, fontSize: 16 }}>{INCIDENT_LABEL[kind]}</h2>
              {items.map(item => {
                const agent = agents.get(item.agentId);
                return (
                  <article key={item.id} className="lv-time">
                    <time>{agent ? <Pip connection={agent.connection} /> : null}</time>
                    {agent ? <Mark name={agent.name} gradKey={agent.gradKey} size={28} /> : <span />}
                    <div>
                      <strong>{item.title}</strong>
                      <p>{agent?.name} · {item.detail}</p>
                      <div className="lv-actions">
                        <button type="button" className="lv-quiet" onClick={() => onSelectAgent(item.agentId)}>Open the agent</button>
                        {item.missionId ? <button type="button" className="lv-quiet" onClick={() => onSelectMission(item.missionId!)}>Open the assignment</button> : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function EconomicsView({ catalog, focus, onFocus }: { catalog: Catalog; focus: EconomicsFocus; onFocus: (focus: EconomicsFocus) => void }) {
  const rows = exampleMonthly(catalog.agents);
  const total = sumExamples(rows);
  const max = rows.reduce((peak, row) => Math.max(peak, row.usd), 0);
  const allocation = exampleAllocation(catalog);
  const volume = sampleVolume(catalog.assignments);
  const layoutCount = catalog.agents.filter(agent => agent.layoutStudy).length;
  return (
    <div className="lv-split">
      <div className="lv-index" role="tablist" aria-label="Economics">
        {ECONOMICS.map(item => (
          <button key={item.id} type="button" aria-current={focus === item.id ? 'true' : undefined} onClick={() => onFocus(item.id)}>
            <strong>{item.label}</strong>
          </button>
        ))}
      </div>
      <article className="lv-doc">
        <div className="lv-reading">
          <p className="lv-kicker">Economics · sample</p>
          <h1>{ECONOMICS.find(item => item.id === focus)?.label}</h1>
          <p className="lv-lede">Illustrative figures are labeled Example. A missing measurement is not shown as zero. The Hermes connector can store token counts. It does not report money.</p>
          {layoutCount > 0 ? <p className="lv-note">{layoutCount} layout stations have no example cost and no measured cost.</p> : null}
          {focus === 'operating' || focus === 'per-agent' ? (
            <>
              <dl className="lv-measure">
                <dt>Measured</dt><dd>Not reported</dd>
                <dt>Example</dt><dd>{total == null ? 'No example in this roster' : money(total)}</dd>
              </dl>
              {rows.length > 0 ? (
                <div className="lv-bars" aria-label="Example cost by agent">
                  {rows.map(row => (
                    <div key={row.agentId} className="lv-bar-row">
                      <span>{row.name}</span>
                      <div className="lv-track"><div className="lv-fill" style={{ width: `${max === 0 ? 0 : (row.usd / max) * 100}%` }} /></div>
                      <span>{money(row.usd)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              <p className="lv-note">Bars are examples for the named cast, not a measurement.</p>
            </>
          ) : null}
          {focus === 'per-assignment' ? (
            <div className="lv-bars">
              {catalog.assignments.map(item => {
                const example = EXAMPLE_ASSIGNMENT[item.id];
                return (
                  <div key={item.id} className="lv-bar-row">
                    <span>{catalog.agents.find(agent => agent.id === item.agentId)?.name}</span>
                    <span>{item.title}</span>
                    <span>{example == null ? 'No example' : `Example ${money(example)}`}</span>
                  </div>
                );
              })}
              <p className="lv-note">Measured cost per assignment: not reported.</p>
            </div>
          ) : null}
          {focus === 'usage' ? (
            <dl className="lv-measure">
              <dt>Measured tokens</dt><dd>Not reported</dd>
              <dt>Example</dt><dd>{EXAMPLE_TOKENS.toLocaleString('en-US')} tokens</dd>
            </dl>
          ) : null}
          {focus === 'volume' ? (
            <dl className="lv-measure">
              <dt>Counted here</dt><dd>{volume.done} done of {volume.total}</dd>
              <dt>What this is</dt><dd>A count of sample assignments marked done. Not telemetry.</dd>
            </dl>
          ) : null}
          {focus === 'reliability' ? (
            <dl className="lv-measure">
              <dt>Counted here</dt><dd>{volume.failed} failed of {volume.total}</dd>
              <dt>What this is</dt><dd>Sample rows only. Not a live reliability rate.</dd>
            </dl>
          ) : null}
          {focus === 'allocation' ? (
            <>
              <p className="lv-note">Example amounts by workspace. Agent HQ does not store departments, so this is not a department allocation.</p>
              <div className="lv-bars">
                {allocation.map(row => (
                  <div key={row.workspaceId} className="lv-bar-row">
                    <span>{row.name}</span>
                    <div className="lv-track">{row.usd != null && total ? <div className="lv-fill" style={{ width: `${(row.usd / total) * 100}%` }} /> : null}</div>
                    <span>{row.usd == null ? 'Not estimated' : `Example ${money(row.usd)}`}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </article>
    </div>
  );
}

export function ConnectView({
  state,
  onDraft,
  onStep,
  onCheck,
  onPreview,
  onAdd,
  onQueue,
}: {
  state: LivingState;
  onDraft: (name: string, specialization: string) => void;
  onStep: (step: number) => void;
  onCheck: () => void;
  onPreview: () => void;
  onAdd: () => void;
  onQueue: () => void;
}) {
  const step = state.connectStep;
  return (
    <div className="lv-split">
      <div className="lv-steps" aria-label="Connection steps">
        {CONNECT_STEPS.map((label, index) => (
          <button key={label} type="button" aria-current={step === index + 1 ? 'step' : undefined} onClick={() => onStep(index + 1)}>
            <b>{index + 1}</b>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <article className="lv-doc">
        <div className="lv-wizard">
          {step === 1 ? (
            <>
              <p className="lv-kicker">Step 1</p>
              <h1>Choose the runtime</h1>
              <p className="lv-lede">Hermes runs beside the agent, on that machine. Agent HQ does not host the model.</p>
              <button type="button" className="lv-choice" aria-pressed="true">Hermes<span>Available in this preview</span></button>
              <button type="button" className="lv-choice" disabled>Other runtimes<span>Not in this prototype</span></button>
              <div className="lv-actions"><button type="button" className="lv-primary" onClick={() => onStep(2)}>Continue</button></div>
            </>
          ) : null}
          {step === 2 ? (
            <>
              <p className="lv-kicker">Step 2</p>
              <h1>Identify the agent</h1>
              <p className="lv-lede">A name and a specialization describe the agent. They do not connect it.</p>
              <form className="lv-form" onSubmit={event => { event.preventDefault(); onStep(3); }}>
                <label>Name
                  <input value={state.connectName} onChange={event => onDraft(event.target.value, state.connectSpecialization)} placeholder="Ledger" />
                </label>
                <label>Specialization
                  <input value={state.connectSpecialization} onChange={event => onDraft(state.connectName, event.target.value)} placeholder="Financial analysis" />
                </label>
                <button type="submit" className="lv-primary" disabled={!state.connectName.trim()}>Continue</button>
              </form>
            </>
          ) : null}
          {step === 3 ? (
            <>
              <p className="lv-kicker">Step 3</p>
              <h1>Register the agent</h1>
              <p className="lv-lede">{state.connectName.trim() || 'This agent'} would be saved to your account in the product. This prototype keeps the draft on the page.</p>
              <p className="lv-note">Registration alone is not a connection. Wait for a heartbeat before treating the agent as online.</p>
              <div className="lv-actions"><button type="button" className="lv-primary" onClick={() => onStep(4)}>Continue</button></div>
            </>
          ) : null}
          {step === 4 ? (
            <>
              <p className="lv-kicker">Step 4</p>
              <h1>Issue a credential</h1>
              <p className="lv-lede">In the product the key is shown once. Agent HQ stores a hash. The key does not belong in the website, a log, or source control.</p>
              <div className="lv-key" aria-hidden="true"><span>ahq_</span><span>••••••••••••</span></div>
              <p className="lv-note">No key was created for this preview. There is nothing to copy.</p>
              <div className="lv-actions"><button type="button" className="lv-primary" onClick={() => onStep(5)}>Continue</button></div>
            </>
          ) : null}
          {step === 5 ? (
            <>
              <p className="lv-kicker">Step 5</p>
              <h1>Install the connector</h1>
              <p className="lv-lede">Put the connector next to Hermes. Leave Hermes on the agent’s machine.</p>
              <ol className="lv-ol">
                <li>Run one connector for this agent.</li>
                <li>Give it the agent key in its own environment, not in the browser.</li>
                <li>Point it at your project’s function URL and the public anon key.</li>
                <li>Leave the Hermes address on localhost until you choose otherwise.</li>
              </ol>
              <details className="lv-details">
                <summary>Technical setup</summary>
                <p>Environment names, not values: <code>AGENT_HQ_URL</code>, <code>AGENT_HQ_ANON_KEY</code>, <code>AGENT_KEY</code>, <code>HERMES_BASE_URL</code>, <code>HERMES_API_KEY</code>.</p>
                <p>The anon key is the public project key. The service-role key does not belong in the connector. Hermes uses <code>API_SERVER_ENABLED</code> and <code>API_SERVER_KEY</code> on its own side. The documented local listener is 127.0.0.1 port 8642.</p>
                <p>This path does not call Telegram, does not replace an existing Telegram webhook, and does not require Telegram Premium.</p>
                <p>Set <code>AGENTHQ_RUNTIME_MODE=emulator</code> for the labeled development emulator, or <code>AGENTHQ_RUNTIME_MODE=hermes</code> with both Hermes values. Empty Hermes settings do not select the emulator. Emulator text is not a live agent. A stop request returns “stopping”. That is not confirmation.</p>
              </details>
              <div className="lv-actions"><button type="button" className="lv-primary" onClick={() => onStep(6)}>Continue</button></div>
            </>
          ) : null}
          {step === 6 ? (
            <>
              <p className="lv-kicker">Step 6</p>
              <h1>Verify the heartbeat</h1>
              <p className="lv-lede">A connection is real after an authenticated heartbeat. Checking from this page cannot reach a runtime.</p>
              <p className="lv-note">{state.heartbeat === 'none' ? 'No runtime answered. The agent is not connected.' : state.heartbeat === 'preview' ? 'You opened the confirmation picture. A heartbeat still has not arrived.' : 'Not checked yet.'}</p>
              <div className="lv-actions">
                <button type="button" className="lv-primary" onClick={onCheck}>Check heartbeat</button>
                <button type="button" className="lv-quiet" onClick={onPreview}>Preview the confirmed screen</button>
              </div>
            </>
          ) : null}
          {step === 7 ? (
            <>
              <p className="lv-kicker">Step 7</p>
              <h1>{state.heartbeat === 'preview' ? 'This is what confirmation looks like' : 'Not confirmed'}</h1>
              <p className="lv-lede">{state.heartbeat === 'preview' ? 'The picture of success is labeled because no heartbeat arrived. The agent is not connected.' : 'A registered record is not a connection. Return to the heartbeat check.'}</p>
              <div className="lv-actions">
                <button type="button" className="lv-quiet" onClick={() => onStep(6)}>Back to heartbeat</button>
                <button type="button" className="lv-primary" onClick={() => onStep(8)}>Continue</button>
              </div>
            </>
          ) : null}
          {step === 8 ? (
            <>
              <p className="lv-kicker">Step 8</p>
              <h1>First assignment</h1>
              <p className="lv-lede">You can draft a test assignment in this prototype. It is queued only on this page, with the status Waiting for agent. It is not sent.</p>
              <div className="lv-actions">
                <button type="button" className="lv-quiet" onClick={onAdd} disabled={!state.connectName.trim()}>Show the draft on the floor</button>
                <button type="button" className="lv-primary" onClick={onQueue} disabled={!state.connectName.trim()}>Queue a test assignment</button>
              </div>
              {!state.connectName.trim() ? <p className="lv-note">Name the agent in step 2 first.</p> : null}
            </>
          ) : null}
        </div>
      </article>
    </div>
  );
}

export function SettingsView() {
  return (
    <div className="lv-scroll">
      <div className="lv-reading">
        <p className="lv-kicker">Settings</p>
        <h1>Account and organization</h1>
        <p className="lv-lede">Organization switching is not available. This sample uses one illustrated company, {`Northwind & Co`}.</p>
        <dl className="lv-spec">
          <div><dt>Account</dt><dd>Sample session. Not your login.</dd></div>
          <div><dt>Organization</dt><dd>Northwind & Co</dd></div>
          <div><dt>Workspaces</dt><dd>Finance, Research, and Operations. In the product, a workspace groups your own agents. It is not a separate client account.</dd></div>
          <div><dt>Team, departments, controls</dt><dd>Not available. They are not presented as working products.</dd></div>
        </dl>
        <h2 style={{ marginTop: 28, fontSize: 16 }}>Current product</h2>
        <p className="lv-note">These open the existing authenticated app. The prototype does not replace it.</p>
        <div className="lv-actions">
          <a className="lv-quiet" href="/app">Headquarters today</a>
          <a className="lv-quiet" href="/app/workforce">Workforce</a>
          <a className="lv-quiet" href="/app/tasks">Tasks</a>
          <a className="lv-quiet" href="/app/activity">Activity</a>
          <a className="lv-quiet" href="/app/clients">Workspaces</a>
          <a className="lv-quiet" href="/app/settings">Account settings</a>
        </div>
      </div>
    </div>
  );
}

export function agentById(catalog: Catalog, id: string | null): Agent | null {
  if (!id) return null;
  return catalog.agents.find(agent => agent.id === id) ?? null;
}
