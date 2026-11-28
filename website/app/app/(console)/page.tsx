import Link from 'next/link';
import { AutoRefresh } from '@/components/hq/AutoRefresh';
import { AssignmentForm } from '@/components/hq/Forms';
import { CommandTable, EmptyState, ErrorNote, Metric, PageHeader, Presence } from '@/components/hq/ui';
import { agentPresence, attentionItems, summarizeOperations } from '@/lib/ops';
import { currentUserId, loadCommands, loadRoster, loadTasks } from '@/lib/queries';
import { activeWorkspace, scopedAgents, scopedCommands, scopedTasks } from '@/lib/scope';

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const userId = await currentUserId();
  const requested = (await searchParams).workspace;
  const [roster, commands, tasks] = await Promise.all([
    loadRoster(userId),
    loadCommands(userId),
    loadTasks(userId),
  ]);
  const workspaceId = roster.workspaces.ok ? activeWorkspace(roster.workspaces.data, requested) : null;
  const agents = roster.agents.ok ? scopedAgents(roster.agents.data, roster.links.ok ? roster.links.data : [], workspaceId) : [];
  const visibleCommands = commands.ok ? scopedCommands(commands.data, agents, workspaceId) : [];
  const visibleTasks = tasks.ok ? scopedTasks(tasks.data, agents, workspaceId) : [];
  const summary = roster.agents.ok && commands.ok ? summarizeOperations(agents, visibleCommands) : null;
  const attention = roster.agents.ok && commands.ok && tasks.ok
    ? attentionItems({ agents, commands: visibleCommands, tasks: visibleTasks }).slice(0, 6)
    : [];

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Headquarters"
        description="Counts below come from your account. A stored status is not treated as a live connection."
      />
      <AutoRefresh />
      {!roster.agents.ok ? <ErrorNote message={roster.agents.error} /> : null}
      {!commands.ok ? <ErrorNote message={commands.error} /> : null}
      {summary && summary.agents === 0 ? (
        <EmptyState
          title="No agents in this view"
          body="Register an agent, issue a connection key, and run the connector beside the runtime. Until a heartbeat arrives, Agent HQ will not show the agent as connected."
          action={<Link className="btn-lime" href="/app/integrations">Set up a connection</Link>}
        />
      ) : null}
      {summary ? (
        <section className="metric-grid">
          <Metric label="Agents" value={summary.agents} detail="Records in this view" />
          <Metric label="Connected" value={summary.connected} detail="Heartbeat within 10 minutes" />
          <Metric label="Heartbeat expired" value={summary.heartbeatExpired} detail="Previously seen, now stale" />
          <Metric label="Working" value={summary.working} detail="Claimed, accepted, or running" />
          <Metric label="Waiting" value={summary.waiting} detail="Queued and not yet claimed" />
          <Metric label="Failed" value={summary.failed} detail="Runtime reported an error" />
          <Metric label="Needs review" value={summary.needsReview} detail="Runtime asked for a person" />
          <Metric label="Done today" value={summary.completedSinceUtcMidnight} detail="Completed since 00:00 UTC" />
        </section>
      ) : null}
      <section className="split">
        <div className="panel">
          <h2>Connection</h2>
          {agents.length === 0 ? <p className="muted">No agents to show.</p> : (
            <ul className="roster">
              {agents.map(agent => (
                <li key={agent.id}>
                  <Link href={`/app/workforce/${agent.id}`}>{agent.name}</Link>
                  <Presence agent={agent} />
                  <span className="muted">{agentPresence(agent).key === 'live' ? (agent.activity || 'Heartbeat received') : 'No current runtime activity'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="panel">
          <h2>Needs you</h2>
          {!tasks.ok ? <ErrorNote message={tasks.error} /> : null}
          {attention.length === 0 ? <p className="muted">Nothing in the failed, review, or expired-heartbeat queues.</p> : (
            <ul className="attention">
              {attention.map(item => (
                <li key={item.id}>
                  <Link href={item.href}>{item.title}</Link>
                  <p>{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>Active and recent assignments</h2>
        <CommandTable
          commands={visibleCommands.filter(command => ['pending', 'claimed', 'acknowledged', 'in_progress', 'failed'].includes(command.status)).slice(0, 8)}
          agents={agents}
        />
      </section>
      <section className="panel">
        <h2>Queue an assignment</h2>
        <AssignmentForm agents={agents} />
      </section>
      <p className="muted">Operating cost is not on this page. No runtime price has been recorded. See Financial Intelligence for the explicit gap.</p>
    </>
  );
}
