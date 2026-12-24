import type { AuthUser } from '@/shared/api/auth'
import type { Workspace } from '@/shared/api/workspaces'
import type { Page, PageBlock, PageBlockTranslation, PageTranslation } from '@/features/pages/api'
import type { Service, ServiceTranslation } from '@/shared/api/services'
import type { Member } from '@/shared/api/team'
import { slugify } from '@/shared/lib/utils'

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

const STAMP = '2026-01-01T00:00:00Z'

/** A page translation (`locale` defaults to `en`, slug from the title). */
export function makePageTranslation(overrides: Partial<PageTranslation> = {}): PageTranslation {
  const locale = overrides.locale ?? 'en'
  const title = overrides.title ?? 'About us'
  return {
    id: `tr-${locale}`,
    locale,
    slug: slugify(title),
    title,
    subtitle: '',
    description: '',
    short_description: '',
    meta_title: '',
    meta_description: '',
    translation_status: 'published',
    created_at: STAMP,
    updated_at: STAMP,
    ...overrides,
  }
}

/** A root page with one `en` translation and no blocks. */
export function makePage(overrides: Partial<Page> = {}): Page {
  return {
    id: 'p1',
    workspace: 'w1',
    type: 'page',
    linked_service: null,
    parent: null,
    order: 0,
    status: 'active',
    translations: [makePageTranslation()],
    blocks: [],
    created_at: STAMP,
    updated_at: STAMP,
    deleted_at: null,
    ...overrides,
  }
}

/** A text block with no translations. */
export function makeBlock(overrides: Partial<PageBlock> = {}): PageBlock {
  return {
    id: 'b1',
    block_type: 'text',
    image: '',
    order: 0,
    disabled_locales: [],
    translations: [],
    gallery_images: [],
    created_at: STAMP,
    updated_at: STAMP,
    ...overrides,
  }
}

/** A block translation holding `content`. */
export function makeBlockTranslation(
  content: Record<string, unknown>,
  locale = 'en',
): PageBlockTranslation {
  return { id: `btr-${locale}`, locale, content, created_at: STAMP, updated_at: STAMP }
}

/** A service translation (`locale` defaults to `en`, slug from the name). */
export function makeServiceTranslation(overrides: Partial<ServiceTranslation> = {}): ServiceTranslation {
  const locale = overrides.locale ?? 'en'
  const name = overrides.name ?? 'Massage'
  return {
    id: `str-${locale}`,
    locale,
    slug: slugify(name),
    name,
    subtitle: '',
    description: '',
    short_description: '',
    translation_status: 'published',
    created_at: STAMP,
    updated_at: STAMP,
    ...overrides,
  }
}

/** An active service with one `en` translation and no price. */
export function makeService(overrides: Partial<Service> = {}): Service {
  return {
    id: 's1',
    workspace: 'w1',
    category: null,
    price: null,
    price_max: null,
    price_type: '',
    duration_minutes: null,
    buffer_minutes: null,
    capacity: null,
    status: 'active',
    auto_confirm: false,
    hero_image: '',
    is_featured: false,
    order: 0,
    translations: [makeServiceTranslation()],
    availabilities: [],
    landing_page_id: null,
    created_at: STAMP,
    updated_at: STAMP,
    deleted_at: null,
    ...overrides,
  }
}

/** A team member (`/team/members/`) with no memberships. */
export function makeMember(overrides: Partial<Member> = {}): Member {
  const first_name = overrides.first_name ?? 'Ana'
  return {
    id: 'u2',
    public_id: 'BTL-U2',
    email: `${first_name.toLowerCase()}@example.com`,
    username: '',
    first_name,
    last_name: '',
    is_tenant_owner: false,
    is_protected: false,
    is_active: true,
    last_login: null,
    memberships: [],
    ...overrides,
  }
}
