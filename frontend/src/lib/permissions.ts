export type UserRole = 'superadmin' | 'admin' | 'editor' | 'viewer' | string | undefined

/** Mirrors backend TenantPermissionMixin: read >= viewer, write >= editor, delete >= admin. */
const ROLE_RANK: Record<string, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
  superadmin: 4,
}

function rank(role: UserRole): number {
  if (!role) return 0
  return ROLE_RANK[role] ?? 0
}

export function canView(role: UserRole): boolean {
  return rank(role) >= ROLE_RANK.viewer
}

export function canEdit(role: UserRole): boolean {
  return rank(role) >= ROLE_RANK.editor
}

export function canDelete(role: UserRole): boolean {
  return rank(role) >= ROLE_RANK.admin
}
