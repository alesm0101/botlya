import { describe, expect, it } from 'vitest'
import {
  canDelete, canEdit, canManageTeam, canManageWorkspace, canPromoteToOwner,
  canViewPlatformTeam, canViewWorkspaceTeam, isTenantOwner, type PermissionUser,
} from './permissions'

const member = (role: PermissionUser['role'], extra: Partial<PermissionUser> = {}): PermissionUser =>
  ({ role, tenant_id: 't1', ...extra })

describe('content permissions', () => {
  it.each([
    ['viewer', false, false],
    ['editor', true, false],
    ['admin', true, true],
  ] as const)('a workspace %s: edit=%s, delete=%s', (role, edit, del) => {
    expect(canEdit(member(role))).toBe(edit)
    expect(canDelete(member(role))).toBe(del)
  })

  it('denies a role without an active tenant, as the backend would (403)', () => {
    const noTenant = member('admin', { tenant_id: null })
    expect(canEdit(noTenant)).toBe(false)
    expect(canDelete(noTenant)).toBe(false)
    expect(canManageWorkspace(noTenant)).toBe(false)
  })

  it('lets tenant owners and platform staff do everything, with or without a role', () => {
    for (const user of [{ is_tenant_owner: true, tenant_id: 't1' }, { is_staff: true, tenant_id: null }]) {
      expect(canEdit(user)).toBe(true)
      expect(canDelete(user)).toBe(true)
      expect(canManageWorkspace(user)).toBe(true)
      expect(isTenantOwner(user)).toBe(true)
    }
  })

  it('denies everything to nobody', () => {
    expect(canEdit(null)).toBe(false)
    expect(canDelete(undefined)).toBe(false)
    expect(canManageTeam(null, 't1')).toBe(false)
  })
})

describe('team permissions', () => {
  it('shows the workspace team to its admins and to owners of that tenant only', () => {
    expect(canViewWorkspaceTeam(member('admin'), 't1')).toBe(true)
    expect(canViewWorkspaceTeam(member('editor'), 't1')).toBe(false)
    const owner = { is_tenant_owner: true, tenant_id: 't1' }
    expect(canViewWorkspaceTeam(owner, 't1')).toBe(true)
    expect(canViewWorkspaceTeam(owner, 't2')).toBe(false)
  })

  it('shows the platform team to owners and staff, not to workspace admins', () => {
    expect(canViewPlatformTeam({ is_tenant_owner: true, tenant_id: 't1' })).toBe(true)
    expect(canViewPlatformTeam({ is_staff: true })).toBe(true)
    expect(canViewPlatformTeam(member('admin'))).toBe(false)
    expect(canManageTeam(member('admin'), 't1')).toBe(true)
    expect(canManageTeam(member('editor'), 't1')).toBe(false)
  })

  it('reserves ownership changes to owners and superusers, never while impersonating', () => {
    expect(canPromoteToOwner({ is_tenant_owner: true })).toBe(true)
    expect(canPromoteToOwner({ is_superuser: true })).toBe(true)
    expect(canPromoteToOwner({ is_staff: true })).toBe(false)
    expect(canPromoteToOwner(member('admin'))).toBe(false)
    expect(canPromoteToOwner({ is_tenant_owner: true, is_hijacked: true })).toBe(false)
  })
})
