import Link from 'next/link';
import { RegisterAgentForm } from '@/components/hq/Forms';
import { AgentMark, EmptyState, ErrorNote, PageHeader, Presence } from '@/components/hq/ui';
import { currentUserId, loadRoster } from '@/lib/queries';
import { activeWorkspace, scopedAgents } from '@/lib/scope';

export default async function WorkforcePage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const userId = await currentUserId();
  const roster = await loadRoster(userId);
  const workspaceId = roster.workspaces.ok ? activeWorkspace(roster.workspaces.data, (await searchParams).workspace) : null;
  const agents = roster.agents.ok ? scopedAgents(roster.agents.data, roster.links.ok ? roster.links.data : [], workspaceId) : [];

  return (
    <>
      <PageHeader eyebrow="Workforce" title="AI workforce" description="Each row is an agent record in your account. Connection comes from a heartbeat, not from the stored status label." />
      {!roster.agents.ok ? <ErrorNote message={roster.agents.error} /> : null}
      {roster.agents.ok && agents.length === 0 ? (
        <EmptyState title="No agents in this view" body="Register the record here, then issue a key from the agent or the integrations page." />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Specialization</th>
                <th>Origin</th>
                <th>Connection</th>
                <th>Key</th>
              </tr>
            </thead>
            <tbody>
              {agents.map(agent => (
                <tr key={agent.id}>
                  <td>
                    <Link href={`/app/workforce/${agent.id}`} className="agent-link">
                      <AgentMark agent={agent} />
                      {agent.name}
                    </Link>
                  </td>
                  <td>{agent.role || 'Not set'}</td>
                  <td>{agent.origin || 'Not reported'}</td>
                  <td><Presence agent={agent} /></td>
                  <td>{agent.hasConnectionKey ? 'Hash stored' : 'No key'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="panel">
        <h2>Register an agent</h2>
        <RegisterAgentForm />
      </section>
    </>
  );
}
