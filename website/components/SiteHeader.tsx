'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

const LINKS = [
  { href: '/#product', label: 'Product' },
  { href: '/#platform', label: 'Platform' },
  { href: '/#capabilities', label: 'Capabilities' },
  { href: '/#solutions', label: 'Solutions' },
  { href: '/#integrations', label: 'Integrations' },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Link href="/" className="logo" aria-label="AgentHQ home" onClick={() => setOpen(false)}>
          Agent<span>HQ</span>
        </Link>
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={open}
          aria-controls="site-nav"
          onClick={() => setOpen(value => !value)}
        >
          {open ? 'Close' : 'Menu'}
        </button>
        <nav id="site-nav" className={open ? 'site-nav open' : 'site-nav'} aria-label="Primary">
          {LINKS.map(link => (
            <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.label}
            </a>
          ))}
          <Link href="/login" className="nav-signin" onClick={() => setOpen(false)}>
            Sign in
          </Link>
          <a href="/#early-access" className="btn-primary nav-cta" onClick={() => setOpen(false)}>
            Request early access
          </a>
        </nav>
      </div>
    </header>
  );
}
