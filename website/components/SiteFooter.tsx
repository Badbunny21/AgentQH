import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div>
          <Link href="/" className="logo" aria-label="AgentHQ home">
            Agent<span>HQ</span>
          </Link>
          <p className="footer-meta">Mission control for the AI workforce</p>
        </div>
        <nav className="footer-links" aria-label="Footer">
          <a href="/#product">Product</a>
          <Link href="/privacy">Privacy policy</Link>
          <a href="mailto:support@agenthq.app">Contact</a>
        </nav>
        <div className="footer-status">
          <p className="footer-meta">Development status · In development</p>
          <p className="footer-meta">© {new Date().getFullYear()} AgentHQ</p>
        </div>
      </div>
    </footer>
  );
}
