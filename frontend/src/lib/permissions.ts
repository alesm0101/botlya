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

import type { WorkspaceRole } from './auth'

export interface PermissionUser {
  role?: WorkspaceRole | null
  is_tenant_owner?: boolean
  is_staff?: boolean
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

export function canView(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  if (user.is_staff) return true
  if (user.is_tenant_owner) return true
  return rank(user.role) >= ROLE_RANK.viewer
}

export function canEdit(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  if (user.is_staff) return true
  if (user.is_tenant_owner) return true
  return rank(user.role) >= ROLE_RANK.editor
}

export function canDelete(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  if (user.is_staff) return true
  if (user.is_tenant_owner) return true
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
  return isTenantOwner(user) || user.role === 'admin'
}

/** True when the active session is a platform staff user (Django is_staff). */
export function isPlatformStaff(user: PermissionUser | null | undefined): boolean {
  return Boolean(user?.is_staff)
}
