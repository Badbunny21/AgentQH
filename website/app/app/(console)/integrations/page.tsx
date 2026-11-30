import Link from 'next/link';
import { ConnectKey, RegisterAgentForm } from '@/components/hq/Forms';
import { ErrorNote, PageHeader, Presence } from '@/components/hq/ui';
import { currentUserId, loadRoster } from '@/lib/queries';

export default async function IntegrationsPage() {
  const userId = await currentUserId();
  const roster = await loadRoster(userId);

  return (
    <>
      <PageHeader
        eyebrow="Integrations"
        title="Connect an agent"
        description="The supported path is a connector that polls Agent HQ and talks to the runtime privately. Telegram is not required."
      />
      <section className="panel">
        <h2>Hermes</h2>
        <ol className="steps">
          <li>Register the agent below and issue a key. The key is shown once.</li>
          <li>Put it in <code>connectors/hermes/.env</code> with your project URL and anon key. Never put the service-role key there.</li>
          <li>Set <code>AGENTHQ_RUNTIME_MODE=emulator</code> for the labeled development emulator, or <code>AGENTHQ_RUNTIME_MODE=hermes</code> with both Hermes variables pointed at a private API server on <code>127.0.0.1:8642</code>. Emulator mode is not selected by leaving those variables empty.</li>
          <li>From the repository root, run <code>npm run connector:hermes</code>.</li>
        </ol>
        <p className="muted">A result that begins with “Development emulator” is not a live agent. Live connectivity is proven only after Hermes completes an assignment and that result shows up here.</p>
        <p className="muted">The edge functions on the hosted project must be the version that accepts reports. This repository copy is not deployed automatically.</p>
      </section>
      <section className="panel">
        <h2>Telegram and Discord</h2>
        <p>The mobile app can still import those channels. Importing a Telegram bot calls <code>setWebhook</code> and can disconnect a bot Hermes is already using. Do not do that to connect Hermes. This desktop app does not start that import.</p>
      </section>
      {!roster.agents.ok ? <ErrorNote message={roster.agents.error} /> : (
        <section className="panel">
          <h2>Keys</h2>
          {roster.agents.data.length === 0 ? <p className="muted">Register an agent first.</p> : roster.agents.data.map(agent => (
            <div key={agent.id} className="key-row">
              <div>
                <Link href={`/app/workforce/${agent.id}`}>{agent.name}</Link>
                <Presence agent={agent} />
              </div>
              <ConnectKey agentId={agent.id} hasKey={agent.hasConnectionKey} />
            </div>
          ))}
        </section>
      )}
      <section className="panel">
        <h2>Register an agent</h2>
        <RegisterAgentForm />
      </section>
    </>
  );
}
