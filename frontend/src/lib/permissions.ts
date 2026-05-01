/**
 * Permission helpers for the active workspace's role.
 *
 * Read   = Viewer (or higher)
 * Write  = Editor (or higher)
 * Delete = Admin
 *
 * Tenant-level capabilities (create/delete workspaces, billing, invite users
 * to the tenant) are NOT covered here — they're gated by `user.is_tenant_owner`.
 *
 * Platform admins (Django staff users without a tenant) manage things via
 * Django Admin, not via this app, so they are NOT granted permissions here.
 */

import type { WorkspaceRole } from './auth'

export interface PermissionUser {
  role?: WorkspaceRole | null
  is_tenant_owner?: boolean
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
  return rank(user.role) >= ROLE_RANK.viewer
}

export function canEdit(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  return rank(user.role) >= ROLE_RANK.editor
}

export function canDelete(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  return rank(user.role) >= ROLE_RANK.admin
}

/** Tenant-level authority: create/delete workspaces, billing, invite users. */
export function isTenantOwner(user: PermissionUser | null | undefined): boolean {
  return Boolean(user?.is_tenant_owner)
}

/**
 * Workspace-management capabilities (rename, locale settings, activate/deactivate).
 * Mirrors the backend IsTenantOwnerOrWorkspaceAdmin permission.
 */
export function canManageWorkspace(user: PermissionUser | null | undefined): boolean {
  if (!user) return false
  return isTenantOwner(user) || user.role === 'admin'
}
