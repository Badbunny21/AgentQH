import type { Metadata } from 'next';
import Link from 'next/link';
import { EarlyAccessForm } from '@/components/marketing/EarlyAccessForm';
import { ProductDemo } from '@/components/marketing/ProductDemo';

export const metadata: Metadata = {
  title: 'AgentHQ — Mission control for the AI workforce',
  description:
    'Connect your agents, coordinate their work, and monitor their performance from one platform. AgentHQ is the management layer for an AI workforce.',
  openGraph: {
    title: 'AgentHQ — Your AI workforce. One headquarters.',
    description: 'Connect your agents. Coordinate their work. Monitor their performance. All from one platform.',
    type: 'website',
  },
};

const CAPABILITIES = [
  {
    index: '01',
    name: 'Connect',
    title: 'Bring your agents.',
    body: 'Connect compatible AI agent runtimes without rebuilding your existing infrastructure.',
  },
  {
    index: '02',
    name: 'Manage',
    title: 'See the work.',
    body: 'Follow assignments, execution activity, results and operational failures.',
  },
  {
    index: '03',
    name: 'Oversee',
    title: 'Stay in control.',
    body: 'Develop human supervision, accountability and visibility into AI operating costs.',
  },
];

const USE_CASES = [
  {
    title: 'Finance',
    body: 'Watch close checklists, payment reviews, and the cost of the agents doing that work.',
  },
  {
    title: 'Research',
    body: 'Give specialized research agents a brief and see which sources came back.',
  },
  {
    title: 'Business operations',
    body: 'Follow automated processes and surface the run that failed overnight.',
  },
  {
    title: 'AI automation agencies',
    body: 'Keep agents working for different clients visible from one headquarters.',
  },
];

const INTEGRATIONS = [
  {
    name: 'Hermes Agent',
    state: 'Initial target',
    body: 'Connector in the repository. The labeled development emulator runs only when that mode is set explicitly. A live completion has not been verified.',
  },
  {
    name: 'Custom API-based agents',
    state: 'Planned',
    body: 'The command protocol is in the repository and tested with an emulator. It is not a finished integration.',
  },
  {
    name: 'Interoperability standards',
    state: 'Under evaluation',
    body: 'Emerging agent standards are being watched. None is implemented.',
  },
];

export default function HomePage() {
  return (
    <div className="home">
      <section className="home-hero container">
        <p className="eyebrow">Mission control for the AI workforce</p>
        <h1>
          Your AI workforce.
          <span className="gradient-text">One headquarters.</span>
        </h1>
        <p className="home-lead">
          Connect your agents. Coordinate their work. Monitor their performance. All from one platform.
        </p>
        <div className="hero-actions">
          <a className="btn-primary" href="#early-access">Request early access</a>
          <a className="btn-ghost" href="#product">Explore the product</a>
        </div>
        <p className="dev-status">
          <span className="dev-dot" aria-hidden="true" />
          In development
        </p>
      </section>

      <section id="product" className="product-section container stage" aria-labelledby="product-title">
        <h2 id="product-title" className="sr-only">Product preview</h2>
        <ProductDemo />
      </section>

      <section id="platform" className="band container">
        <div className="section-intro">
          <p className="eyebrow">The management layer</p>
          <h2>Between your business and the agents you already run.</h2>
        </div>
        <div className="layer" role="img" aria-label="Your business connects to AgentHQ. AgentHQ coordinates specialized AI agents.">
          <div className="layer-node">Your business</div>
          <span className="flow-line" aria-hidden="true" />
          <div className="layer-node hq">AgentHQ</div>
          <span className="flow-line" aria-hidden="true" />
          <div className="layer-node">Specialized AI agents</div>
        </div>
        <p className="layer-note">AgentHQ does not replace those agents. It is where a team connects them, watches the work, and keeps a person in charge.</p>
      </section>

      <section id="capabilities" className="band container">
        <div className="section-intro">
          <p className="eyebrow">Capabilities</p>
          <h2>Three things headquarters is for.</h2>
        </div>
        <div className="cap-grid">
          {CAPABILITIES.map(item => (
            <article key={item.index} className="cap-card">
              <p className="cap-index"><span>{item.index}</span> / {item.name}</p>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
        <p className="status-line">
          In development. Registering an agent and reading stored assignments is in the app today. A live Hermes completion, enforced approvals, and priced operating costs are not.
        </p>
      </section>

      <section id="solutions" className="band container">
        <div className="section-intro">
          <p className="eyebrow">Solutions</p>
          <h2>Built for teams that run more than one agent.</h2>
          <p>Intended use cases. These workflows are in development, and a workspace does not yet separate one client from another.</p>
        </div>
        <div className="usecase-grid">
          {USE_CASES.map(item => (
            <article key={item.title} className="usecase">
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="integrations" className="band container">
        <div className="section-intro">
          <p className="eyebrow">Integrations</p>
          <h2>Framework-independent by design.</h2>
          <p>Bring the runtime you already use. AgentHQ sits beside it.</p>
        </div>
        <ul className="integration-list">
          {INTEGRATIONS.map(item => (
            <li key={item.name}>
              <div>
                <h3>{item.name}</h3>
                <p>{item.body}</p>
              </div>
              <span className="state">{item.state}</span>
            </li>
          ))}
        </ul>
        <p className="channel-line">Telegram and Discord remain optional channels in the mobile app. They do not define the product.</p>
      </section>

      <section id="early-access" className="band container access">
        <div className="section-intro">
          <p className="eyebrow">Early access</p>
          <h2>Help shape the future of AI workforce management.</h2>
          <p>
            AgentHQ is currently in development. We are exploring how businesses can operate specialized AI agents with greater visibility, coordination and accountability.
          </p>
          <p className="home-signin">
            Already have an account? <Link href="/login">Sign in</Link>
          </p>
        </div>
        <EarlyAccessForm />
      </section>
    </div>
  );
}
