import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Product preview — AgentHQ',
  description: 'The public homepage includes a labeled sample of the AgentHQ desktop headquarters.',
};

export default function PreviewPage() {
  return (
    <article className="container legal-page">
      <p className="eyebrow">Product</p>
      <h1>The preview lives on the homepage</h1>
      <p>
        The public homepage includes an interactive sample of the desktop headquarters. The names, assignments, and heartbeats in that sample are demonstration data. They are not live agent activity.
      </p>
      <div className="hero-actions">
        <Link className="btn-primary" href="/#product">Explore the product</Link>
        <Link className="btn-ghost" href="/#early-access">Request early access</Link>
      </div>
      <section>
        <h2>What the signed-in app can show</h2>
        <p>Stored assignments, reported results and failures, and heartbeat age. The page refreshes from the database. It is not a live stream. A stored status is not treated as proof that an agent is working.</p>
        <p>Workspaces group agents inside one account. They are not a boundary between clients. Departments, approval rules, and priced operating costs are not enforced.</p>
        <p>The Hermes connector is in the repository. The labeled development emulator runs only when that mode is set explicitly. A real Hermes completion has not been verified.</p>
      </section>
    </article>
  );
}
