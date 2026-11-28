// Application mirror of the organization policies in
// supabase/migrations/20261125160000_execution_reliability.sql.
// Authenticated policies are OR-combined with the existing user_id policies.
// A null organization_id does not grant membership access.

export const ORG_ROLES = ['owner', 'administrator', 'manager', 'operator', 'viewer'] as const;
export type OrgRole = typeof ORG_ROLES[number];

const WRITER_ROLES: OrgRole[] = ['owner', 'administrator', 'manager', 'operator'];
const CLIENT_ADMIN_ROLES: OrgRole[] = ['owner', 'administrator'];
const CLIENT_EDITOR_ROLES: OrgRole[] = ['owner', 'administrator', 'manager'];

export interface Membership {
  organizationId: string;
  userId: string;
  role: OrgRole;
}

export interface Actor {
  userId: string | null;
}

function membership(actor: Actor, organizationId: string | null | undefined, memberships: Membership[]): Membership | null {
  if (!actor.userId || !organizationId) return null;
  return memberships.find(item => item.userId === actor.userId && item.organizationId === organizationId) ?? null;
}

export function canSelectOwnedOrOrg(
  actor: Actor,
  row: { userId: string; organizationId?: string | null },
  memberships: Membership[],
): boolean {
  if (!actor.userId) return false;
  if (actor.userId === row.userId) return true;
  return membership(actor, row.organizationId, memberships) !== null;
}

export function canInsertOrgCommand(
  actor: Actor,
  row: { userId: string; organizationId?: string | null },
  memberships: Membership[],
): boolean {
  if (!actor.userId || actor.userId !== row.userId || !row.organizationId) return false;
  const role = membership(actor, row.organizationId, memberships)?.role;
  return role ? WRITER_ROLES.includes(role) : false;
}

export function canSelectClientWorkspace(
  actor: Actor,
  organizationId: string,
  memberships: Membership[],
): boolean {
  return membership(actor, organizationId, memberships) !== null;
}

export function canManageClientWorkspace(
  actor: Actor,
  organizationId: string,
  memberships: Membership[],
): boolean {
  const role = membership(actor, organizationId, memberships)?.role;
  return role ? CLIENT_EDITOR_ROLES.includes(role) : false;
}

export function canAdministerOrganization(
  actor: Actor,
  organizationId: string,
  memberships: Membership[],
): boolean {
  const role = membership(actor, organizationId, memberships)?.role;
  return role ? CLIENT_ADMIN_ROLES.includes(role) : false;
}
