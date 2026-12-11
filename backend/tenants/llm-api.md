# Tenants / Workspaces API Reference

> Last updated: 2026-12-11

## Workspaces

### GET /api/workspaces/
- Auth: IsAuthenticated
- Response 200: `[{id, tenant, name, slug, active, default_locale, supported_locales, created_at, updated_at}]`
- Response 403: `{"detail": "Authentication credentials were not provided."}`
- Notes: NOT paginated. Returns the active workspaces (of active tenants) the user can reach: explicit `WorkspaceMembership`, or every workspace of a tenant they own — across all their tenants. Staff (`is_staff`) see every active workspace of every active tenant (`tenant`, `tenant_name`, `tenant_slug` tell them apart).

### POST /api/workspaces/
- Request: `{name, tenant?}`. Created in the caller's tenant; staff send `tenant` (the tenant they're viewing). Staff without `tenant` use the tenant of their active workspace. 400 `{"tenant": "Tenant not found."}` for an unknown, inactive or malformed id; 400 `{"tenant": "Pick a tenant…"}` for staff with no tenant at all. The creator gets an admin `WorkspaceMembership` only in tenants they belong to.

### GET /api/workspaces/:id/
- Auth: IsAuthenticated
- Response 200: `{id, tenant, name, slug, active, created_at, updated_at}`
- Response 404: `{"detail": "Not found."}` (also returned if workspace belongs to another tenant)

### POST /api/workspaces/:id/activate/
- Auth: IsAuthenticated
- Request: (empty body)
- Response 200: `{workspace: {…}, user: {…same shape as /api/auth/me/}}`
- Response 202: `{requires_2fa_setup: true}` — the target tenant requires 2FA and the user has none (also for staff); nothing is activated.
- Response 400: `{"detail": "This workspace is not active.", "code": "workspace_inactive"}` (inactive workspace or tenant)
- Response 404: `{"detail": "Not found."}` (workspace the user can't reach; staff reach every workspace)
- Notes: Sets `request.user.active_workspace = <workspace>` and persists. Subsequent API requests are scoped to it (`request.workspace`); for staff it is also "the tenant being viewed" (`core.tenancy.viewed_tenant`). The SPA activates every workspace it selects (no local-only selection).

---

## Auth (workspace-related fields)

The login (`POST /api/auth/login/`) and me (`GET /api/auth/me/`) endpoints return the following tenant/workspace fields in addition to the user's own data:

- `tenant_id`: integer or `null`
- `tenant_slug`: string or `null`
- `active_workspace_id`: string (UUID) or `null`
- `active_workspace_name`: string or `null`
- `active_workspace_slug`: string or `null`

`tenant_slug` is used by the frontend to build public URLs (e.g., `/p/<tenant_slug>/<active_workspace_slug>/services/<slug>`).

The payload also carries `is_staff` and `is_superuser` (booleans). Superusers alone manage identity (email, password) and tenant ownership; plain staff keep operational access (see ARCHITECTURE.md, "Staff vs superuser").

If the authenticated user has no `active_workspace` set, one is auto-assigned and persisted via `User.default_workspace()`: the oldest active workspace with a `WorkspaceMembership`, else one of a tenant the user owns (soft-deleted workspaces and inactive tenants are skipped). The renamed `User.active_workspace` field is the user's currently selected workspace (UI session state); per-workspace permissions live in `WorkspaceMembership`.
