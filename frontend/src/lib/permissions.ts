/**
 * Permission helpers mirroring the backend's TenantPermissionMixin role hierarchy.
 *
 * Read   = Viewer (or higher)
 * Write  = Editor (or higher)
 * Delete = Admin (or higher)
 *
 * NOTE: Platform admins (Django staff users without a tenant) are intended to
 * manage the platform via Django Admin, not via this app, so they are NOT
 * granted permissions here. The frontend uses the user's `role` only.
 */

export interface PermissionUser {
  role?: string | null
}

const ROLE_RANK: Record<string, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  superadmin: 4,
}

function rank(role: string | null | undefined): number {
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
