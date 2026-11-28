import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AutoRefresh } from '@/components/hq/AutoRefresh';
import { AssignmentForm, ConnectKey } from '@/components/hq/Forms';
import { AgentMark, CommandTable, EmptyState, ErrorNote, PageHeader, Presence } from '@/components/hq/ui';
import { COMMAND_STATUS_LABEL, formatWhen } from '@/lib/ops';
import { currentUserId, loadActivities, loadCommands, loadMessages, loadReports, loadRoster } from '@/lib/queries';

const TABS = ['overview', 'tasks', 'activity', 'conversations', 'performance', 'configuration'] as const;
type Tab = (typeof TABS)[number];

export default async function AgentPage({
  params,
  searchParams,
}: {
  params: Promise<{ agentId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { agentId } = await params;
  const requested = (await searchParams).tab;
  const tab: Tab = TABS.includes(requested as Tab) ? requested as Tab : 'overview';
  const userId = await currentUserId();
  const roster = await loadRoster(userId);
  if (!roster.agents.ok) return <ErrorNote message={roster.agents.error} />;
  const agent = roster.agents.data.find(item => item.id === agentId);
  if (!agent) notFound();
  const [commands, reports, activities, messages] = await Promise.all([
    loadCommands(userId),
    loadReports(userId),
    loadActivities(userId),
    loadMessages(userId, agentId),
  ]);
  const mine = commands.ok ? commands.data.filter(command => command.agentId === agentId) : [];
  const current = mine.find(command => ['pending', 'claimed', 'acknowledged', 'in_progress'].includes(command.status));
  const agentReports = reports.ok ? reports.data.filter(report => report.agentId === agentId) : [];
  const done = mine.filter(command => command.status === 'done').length;
  const failed = mine.filter(command => command.status === 'failed').length;

  return (
    <>
      <PageHeader
        eyebrow="Agent"
        title={agent.name}
        description={agent.role || 'No specialization recorded'}
        action={<Presence agent={agent} />}
      />
      <div className="agent-identity">
        <AgentMark agent={agent} />
        <div>
          <p>{agent.bio || 'No description recorded.'}</p>
          <p className="muted">Origin: {agent.origin || 'Not reported'}. Department, supervisor, permissions, and risk class are not stored yet.</p>
        </div>
      </div>
      <nav className="tabs" aria-label="Agent sections">
        {TABS.map(item => (
          <Link key={item} href={`/app/workforce/${agent.id}?tab=${item}`} className={item === tab ? 'active' : undefined}>
            {item}
          </Link>
        ))}
      </nav>
      <AutoRefresh />
      {tab === 'overview' ? (
        <section className="split">
          <div className="panel">
            <h2>Now</h2>
            <p>Connection: <Presence agent={agent} /></p>
            <p className="muted">Last heartbeat: {agent.lastHeartbeatAt ? formatWhen(agent.lastHeartbeatAt) : 'None recorded'}</p>
            <p className="muted">Stored activity text: {agent.activity || 'None'}. This text is not live execution.</p>
            <h2>Current assignment</h2>
            {current ? <p><Link href={`/app/tasks/${current.id}`}>{current.command}</Link> · {COMMAND_STATUS_LABEL[current.status] ?? current.status}</p> : <p className="muted">No open assignment.</p>}
          </div>
          <div className="panel">
            <h2>Queue work</h2>
            <AssignmentForm agents={[agent]} />
          </div>
        </section>
      ) : null}
      {tab === 'tasks' ? (
        <section className="panel">
          {!commands.ok ? <ErrorNote message={commands.error} /> : <CommandTable commands={mine} agents={[agent]} />}
        </section>
      ) : null}
      {tab === 'activity' ? (
        <section className="panel">
          {!reports.ok ? <ErrorNote message={reports.error} /> : agentReports.length === 0 ? <EmptyState title="No execution reports" body="Reports appear after a connector sends them." /> : (
            <ul className="feed">
              {agentReports.slice(0, 40).map(report => (
                <li key={report.id}>
                  <span className="pill neutral">{report.kind}</span>
                  <p>{report.message || 'No message'}</p>
                  <time>{formatWhen(report.createdAt)}</time>
                </li>
              ))}
            </ul>
          )}
          {!activities.ok ? <ErrorNote message={activities.error} /> : null}
        </section>
      ) : null}
      {tab === 'conversations' ? (
        <section className="panel">
          <p className="muted">These are stored messages. This page does not send a message to a runtime.</p>
          {!messages.ok ? <ErrorNote message={messages.error} /> : messages.data.length === 0 ? <EmptyState title="No stored messages" body="Nothing has been saved for this agent." /> : (
            <ul className="feed">
              {messages.data.map(message => (
                <li key={message.id}>
                  <span className="pill neutral">{message.role}</span>
                  <p>{message.text}</p>
                  <time>{formatWhen(message.createdAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {tab === 'performance' ? (
        <section className="panel">
          <p>Done: {commands.ok ? done : 'Unavailable'}</p>
          <p>Failed: {commands.ok ? failed : 'Unavailable'}</p>
          <p>Reports: {reports.ok ? agentReports.length : 'Unavailable'}</p>
          <p className="muted">No success score, time saved, or cost is calculated. A progress percentage is not shown unless a report included one, and the connector does not invent one.</p>
        </section>
      ) : null}
      {tab === 'configuration' ? (
        <section className="panel">
          <h2>Connection key</h2>
          <ConnectKey agentId={agent.id} hasKey={agent.hasConnectionKey} />
          <p className="muted">Run the connector from the repository with this key. Setup is documented in connectors/hermes/README.md. Permissions and risk classification are not configurable yet.</p>
        </section>
      ) : null}
    </>
  );
}
