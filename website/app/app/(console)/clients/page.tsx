import { WorkspaceForm } from '@/components/hq/Forms';
import { EmptyState, ErrorNote, PageHeader } from '@/components/hq/ui';
import { currentUserId, loadRoster } from '@/lib/queries';

export default async function ClientsPage() {
  const userId = await currentUserId();
  const roster = await loadRoster(userId);
  const workspaces = roster.workspaces.ok ? roster.workspaces.data : [];
  const links = roster.links.ok ? roster.links.data : [];
  const agents = roster.agents.ok ? roster.agents.data : [];

  return (
    <>
      <PageHeader
        eyebrow="Workspaces"
        title="Client workspaces"
        description="These are personal groupings of your own agents. They are not isolated client tenants, and they do not have separate permissions or billing."
      />
      <div className="banner">Organization membership and cross-client isolation are not in the database. Do not put two clients' secrets in one account and expect this screen to separate them.</div>
      {!roster.workspaces.ok ? <ErrorNote message={roster.workspaces.error} /> : null}
      {!roster.links.ok ? <ErrorNote message={roster.links.error} /> : null}
      {roster.workspaces.ok && workspaces.length === 0 ? <EmptyState title="No workspaces" body="Create a named group for agents you already own. Linking an agent to a workspace is still done in the mobile app." /> : (
        <div className="card-grid">
          {workspaces.map(workspace => {
            const members = links.filter(link => link.workspaceId === workspace.id);
            const names = members.map(link => agents.find(agent => agent.id === link.agentId)?.name).filter(Boolean);
            return (
              <article key={workspace.id} className="panel">
                <h2>{workspace.name}</h2>
                <p>{workspace.description || 'No description.'}</p>
                <p className="muted">{names.length ? names.join(', ') : 'No agents linked. The mobile app can attach agents. An agent can belong to only one workspace.'}</p>
              </article>
            );
          })}
        </div>
      )}
      <section className="panel">
        <h2>Create a workspace</h2>
        <WorkspaceForm />
      </section>
    </>
  );
}
