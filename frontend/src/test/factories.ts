import type { AuthUser } from '@/lib/auth'
import type { Workspace } from '@/lib/workspaces'

/** Complete `Workspace` with sensible defaults; override what the test needs. */
export function makeWorkspace(overrides: Partial<Workspace> & Pick<Workspace, 'id' | 'tenant' | 'tenant_name'>): Workspace {
  return {
    tenant_slug: `${overrides.tenant}-slug`,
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

/**
 * Complete `AuthUser` (the `/auth/me/` payload) with defaults: a user with no
 * tenant. Pass `tenant` to place them in one, as the backend would (tenant
 * fields + a `tenants` entry); other overrides win.
 */
export function makeUser(
  overrides: Partial<AuthUser> = {},
  tenant?: { id: string; name: string },
): AuthUser {
  const tenantFields: Partial<AuthUser> = tenant
    ? {
        tenant_id: tenant.id,
        tenant_name: tenant.name,
        tenant_slug: `${tenant.id}-slug`,
        tenant_public_id: `BTL-T-${tenant.id.toUpperCase()}`,
        tenants: [{ id: tenant.id, name: tenant.name, slug: `${tenant.id}-slug`, public_id: `BTL-T-${tenant.id.toUpperCase()}`, is_owner: false }],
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
