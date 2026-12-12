import type { AuthUser } from '@/lib/auth'
import type { Workspace } from '@/lib/workspaces'

/** Complete `Workspace` with sensible defaults; override what the test needs. */
export function makeWorkspace(overrides: Partial<Workspace> & Pick<Workspace, 'id' | 'tenant' | 'tenant_name'>): Workspace {
  return {
    tenant_slug: `${overrides.tenant}-slug`, // same as tenantEntry()
    name: `${overrides.tenant_name} ${overrides.id}`,
    slug: overrides.id,
    active: true,
    default_locale: 'en',
    supported_locales: ['en'],
    locales_with_content: ['en'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    deleted_at: null,
    ...overrides,
  }
}

type TenantEntry = AuthUser['tenants'][number]

/** A `tenants` entry, as the backend lists a membership. */
export function tenantEntry(id: string, name: string, is_owner = false): TenantEntry {
  return { id, name, slug: `${id}-slug`, public_id: `BTL-T-${id.toUpperCase()}`, is_owner }
}

/**
 * Complete `AuthUser` (the `/auth/me/` payload) with defaults: a user with no
 * tenant and no active workspace. With `activeWorkspace`, fills the
 * `active_workspace_*` and `tenant_*` fields from it, as the backend does
 * after an activation; the user is listed as a member of that tenant unless
 * `member: false` (platform staff without a membership get `tenants: []`).
 * Only workspace/tenant fields: pass the membership's `role` (or
 * `is_tenant_owner`) in `overrides`, which win over everything.
 */
export function makeUser(
  overrides: Partial<AuthUser> = {},
  { activeWorkspace, member = true }: { activeWorkspace?: Workspace; member?: boolean } = {},
): AuthUser {
  const ws = activeWorkspace
  const tenantFields: Partial<AuthUser> = ws
    ? {
        active_workspace_id: ws.id,
        active_workspace_name: ws.name,
        active_workspace_slug: ws.slug,
        tenant_id: ws.tenant,
        tenant_name: ws.tenant_name,
        tenant_slug: ws.tenant_slug,
        tenant_public_id: `BTL-T-${ws.tenant.toUpperCase()}`,
        tenants: member ? [tenantEntry(ws.tenant, ws.tenant_name)] : [],
      }
    : {}
  return {
    id: 'u1',
    public_id: 'BTL-TEST01',
    username: '',
    email: 'user@example.com',
    first_name: '',
    last_name: '',
    date_joined: '2026-01-01T00:00:00Z',
    last_login: null,
    role: null,
    is_tenant_owner: false,
    is_staff: false,
    is_superuser: false,
    is_hijacked: false,
    hijacker_id: null,
    hijacker_email: null,
    tenant_id: null,
    tenant_name: null,
    tenant_slug: null,
    tenant_public_id: null,
    tenants: [],
    tenant_require_2fa: false,
    active_workspace_id: null,
    active_workspace_name: null,
    active_workspace_slug: null,
    ui_locale: null,
    theme: 'system',
    has_password: true,
    purge_retention_days: 30,
    ...tenantFields,
    ...overrides,
  }
}
