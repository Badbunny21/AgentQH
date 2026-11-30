'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Building2,
  CircleDollarSign,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Menu,
  Plug,
  Search,
  Settings,
  Shield,
  Users,
  Waypoints,
} from 'lucide-react';
import { authFailureMessage } from '@/lib/authErrors';
import { createClient } from '@/lib/supabase/client';
import type { WorkspaceRecord } from '@/lib/types';

const NAV = [
  {
    label: 'Workspace',
    items: [
      { href: '/app', label: 'Overview', icon: LayoutDashboard },
      { href: '/app/workforce', label: 'AI Workforce', icon: Bot },
      { href: '/app/tasks', label: 'Tasks', icon: ListTodo },
      { href: '/app/activity', label: 'Activity', icon: Activity },
      { href: '/app/approvals', label: 'Needs You', icon: Bell },
    ],
  },
  {
    label: 'Management',
    items: [
      { href: '/app/clients', label: 'Client Workspaces', icon: Building2 },
      { href: '/app/departments', label: 'Departments', icon: Waypoints, planned: true },
      { href: '/app/finances', label: 'Financial Intelligence', icon: CircleDollarSign },
      { href: '/app/controls', label: 'Internal Controls', icon: Shield, planned: true },
    ],
  },
  {
    label: 'Configuration',
    items: [
      { href: '/app/integrations', label: 'Integrations', icon: Plug },
      { href: '/app/team', label: 'Team Members', icon: Users, planned: true },
      { href: '/app/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export function AppShell({
  email,
  name,
  workspaces,
  attention,
  children,
}: {
  email: string;
  name: string;
  workspaces: WorkspaceRecord[];
  attention: number | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const workspace = params.get('workspace') ?? '';

  function chooseWorkspace(id: string) {
    const next = new URLSearchParams(params.toString());
    if (id) next.set('workspace', id);
    else next.delete('workspace');
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  async function signOut() {
    setAuthError(null);
    try {
      const { error } = await createClient().auth.signOut();
      if (error) {
        setAuthError(authFailureMessage(error));
        return;
      }
    } catch (caught) {
      setAuthError(authFailureMessage(caught));
      return;
    }
    router.push('/login');
    router.refresh();
  }

  if (pathname.startsWith('/app/workspace-lab')) return <>{children}</>;

  return (
    <div className="shell">
      <aside className={open ? 'sidebar open' : 'sidebar'}>
        <Link href="/app" className="side-logo">Agent<span>HQ</span></Link>
        {NAV.map(group => (
          <div key={group.label} className="nav-group">
            <p>{group.label}</p>
            {group.items.map(item => {
              const active = item.href === '/app' ? pathname === '/app' : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} className={active ? 'nav-item active' : 'nav-item'} onClick={() => setOpen(false)}>
                  <Icon size={16} strokeWidth={1.75} />
                  <span>{item.label}</span>
                  {item.planned ? <em>Planned</em> : null}
                </Link>
              );
            })}
          </div>
        ))}
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button className="icon-btn menu-btn" type="button" aria-label="Open navigation" onClick={() => setOpen(value => !value)}>
            <Menu size={18} />
          </button>
          <div className="account-lock">
            <span className="eyebrow">Account</span>
            <strong>{name || 'Personal account'}</strong>
            <span>Organization switching is not available</span>
          </div>
          <label className="workspace-select">
            <span className="eyebrow">Workspace</span>
            <select value={workspaces.some(item => item.id === workspace) ? workspace : ''} onChange={event => chooseWorkspace(event.target.value)}>
              <option value="">All linked agents</option>
              {workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <form action="/app/search" className="search">
            <Search size={15} />
            <input name="q" placeholder="Search agents and assignments" aria-label="Search agents and assignments" />
          </form>
          <Link href="/app/approvals" className="icon-btn" aria-label={attention === null ? 'Needs you, count unavailable' : `${attention} items need you`}>
            <Bell size={16} />
            {attention === null ? <i /> : attention > 0 ? <b>{attention > 99 ? '99+' : attention}</b> : null}
          </Link>
          <Link href="/app/integrations" className="btn-lime">Connect agent</Link>
          <Link href="/app/settings" className="user-chip">{email}</Link>
          <button className="icon-btn" type="button" aria-label="Sign out" onClick={signOut}><LogOut size={16} /></button>
        </header>
        {authError ? <p className="form-error refresh-note" role="alert">{authError}</p> : null}
        <div className="content">{children}</div>
      </div>
    </div>
  );
}
