/**
 * Permission helpers for the active workspace's role.
 *
 * Read   = Viewer (or higher)
 * Write  = Editor (or higher)
 * Delete = Admin
 *
 * Tenant owners (`is_tenant_owner=True`) bypass these checks and pass every
 * level — they have authority over the whole tenant, including all content
 * inside any workspace, regardless of per-workspace memberships.
 *
 * Platform staff (`is_staff=True`) also bypass — they get god-mode in the
 * SPA so they can edit any tenant's content without impersonating. The
 * persistent StaffBanner makes the elevated session visible at all times.
 *
 * Tenant-level capabilities (create/delete workspaces, billing, invite users
 * to the tenant) are gated by the dedicated `isTenantOwner` helper below.
 */

import type { WorkspaceRole } from '@/shared/api/auth'

export interface PermissionUser {
  role?: WorkspaceRole | null
  is_tenant_owner?: boolean
  is_staff?: boolean
  is_superuser?: boolean
  /** True during a django-hijack impersonation (support-only session). */
  is_hijacked?: boolean
  tenant_id?: string | null
}

const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
}

function rank(role: WorkspaceRole | null | undefined): number {
  if (!role) return 0
  return ROLE_RANK[role] ?? 0
}

// Mirrors the backend IsTenant* permission classes which require
// `request.tenant` (= user.tenant) to be set before checking the role.
// Without this guard a user with a workspace membership but no tenant
// would see the buttons in the SPA (because role is poblated) and then
// hit a 403 on every API call. Bypass for staff and tenant owners
// (the backend bypasses them at this layer too).
function hasTenantContext(user: PermissionUser): boolean {
  return user.is_staff
    || user.is_tenant_owner
    || Boolean(user.tenant_id)
}

export function canEdit(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  if (user.is_staff) return true
  if (user.is_tenant_owner) return true
  if (!hasTenantContext(user)) return false
  return rank(user.role) >= ROLE_RANK.editor
}

export function canDelete(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  if (user.is_staff) return true
  if (user.is_tenant_owner) return true
  if (!hasTenantContext(user)) return false
  return rank(user.role) >= ROLE_RANK.admin
}

/** Tenant-level authority: create/delete workspaces, billing, invite users. */
export function isTenantOwner(user: PermissionUser | null | undefined): boolean {
  return Boolean(user?.is_tenant_owner) || Boolean(user?.is_staff)
}

/**
 * Workspace-management capabilities (rename, locale settings, activate/deactivate).
 * Mirrors the backend IsTenantOwnerOrWorkspaceAdmin permission.
 */
export function canManageWorkspace(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  if (user.is_staff) return true
  if (isTenantOwner(user)) return true
  if (!hasTenantContext(user)) return false
  return user.role === 'admin'
}

/** True when the active session is a platform staff user (Django is_staff;
 *  `createsuperuser` always sets it — same rule as the backend's workspace /
 *  tenant staff checks). */
export function isPlatformStaff(user: PermissionUser | null | undefined): boolean {
  return Boolean(user?.is_staff)
}

// ----- Team management helpers -----

/** True when the user can see the Workspace tab of /team for a given workspace. */
export function canViewWorkspaceTeam(
  user: PermissionUser | null | undefined,
  workspaceTenantId: string | null | undefined,
  // The user's `role` is for the active workspace. To check across workspaces
  // the SPA passes the active workspace's tenant; the role check assumes the
  // active workspace IS the one being asked about.
): boolean {
  if (!user) return false
  if (user.is_staff) return true
  if (user.is_tenant_owner && workspaceTenantId && user.tenant_id === workspaceTenantId) {
    return true
  }
  return user.role === 'admin'
}

/** True when the user can see the Platform tab of /team. */
export function canViewPlatformTeam(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  if (user.is_staff) return true
  return Boolean(user.is_tenant_owner) && Boolean(user.tenant_id)
}

/**
 * Whether the user may promote/demote/invite/remove tenant owners.
 * Ownership is reserved for owners and superusers (plain staff can't), and
 * never from an impersonated session (mirrors team.permissions + the
 * backend `hijacked_session` guard).
 */
export function canPromoteToOwner(user: PermissionUser | null | undefined): boolean {
  if (!user || user.is_hijacked) return false
  return Boolean(user.is_superuser) || Boolean(user.is_tenant_owner)
}

/** True when the user can see the /team page in any tab. Used by sidebar nav. */
export function canManageTeam(
  user: PermissionUser | null | undefined,
  activeWorkspaceTenantId: string | null | undefined,
): boolean {
  return canViewWorkspaceTeam(user, activeWorkspaceTenantId) || canViewPlatformTeam(user)
}
