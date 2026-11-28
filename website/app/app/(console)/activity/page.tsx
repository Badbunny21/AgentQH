import { AutoRefresh } from '@/components/hq/AutoRefresh';
import { ErrorNote, PageHeader } from '@/components/hq/ui';
import { formatWhen } from '@/lib/ops';
import { currentUserId, loadActivities, loadReports, loadRoster } from '@/lib/queries';
import { activeWorkspace, scopedAgents } from '@/lib/scope';

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const userId = await currentUserId();
  const requested = (await searchParams).workspace;
  const [roster, reports, activities] = await Promise.all([loadRoster(userId), loadReports(userId), loadActivities(userId)]);
  const workspaceId = roster.workspaces.ok ? activeWorkspace(roster.workspaces.data, requested) : null;
  const agents = roster.agents.ok ? scopedAgents(roster.agents.data, roster.links.ok ? roster.links.data : [], workspaceId) : [];
  const ids = workspaceId ? new Set(agents.map(agent => agent.id)) : null;
  const names = new Map(agents.map(agent => [agent.id, agent.name]));
  const reportRows = reports.ok ? reports.data.filter(report => !ids || ids.has(report.agentId)) : [];
  const activityRows = activities.ok ? activities.data.filter(activity => !ids || (activity.agentId ? ids.has(activity.agentId) : false)) : [];

  return (
    <>
      <PageHeader eyebrow="Activity" title="Activity" description="Execution reports and mobile activity records are listed separately. One is not converted into the other." />
      <AutoRefresh />
      <section className="panel">
        <h2>Execution reports</h2>
        {!reports.ok ? <ErrorNote message={reports.error} /> : reportRows.length === 0 ? <p className="muted">No execution reports.</p> : (
          <ul className="feed">
            {reportRows.map(report => (
              <li key={report.id}>
                <span className="pill neutral">{report.kind}</span>
                <p>{report.message || 'No message'} · {names.get(report.agentId) ?? 'Agent'}</p>
                <time>{formatWhen(report.createdAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <h2>Recorded activity</h2>
        {!activities.ok ? <ErrorNote message={activities.error} /> : activityRows.length === 0 ? <p className="muted">No activity records.</p> : (
          <ul className="feed">
            {activityRows.map(activity => (
              <li key={activity.id}>
                <span className="pill neutral">{activity.type}</span>
                <p>{activity.summary}</p>
                <time>{formatWhen(activity.createdAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
