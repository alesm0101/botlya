# Tenants / Workspaces API Reference

> Last updated: 2026-04-17

## Workspaces

### GET /api/workspaces/
- Auth: IsAuthenticated
- Response 200: `[{id, tenant, name, slug, active, default_locale, supported_locales, created_at, updated_at}]`
- Response 403: `{"detail": "Authentication credentials were not provided."}`
- Notes: NOT paginated. Returns the active workspaces of the authenticated user's tenant. Returns empty array if the user has no tenant. Staff users see all workspaces.

### GET /api/workspaces/:id/
- Auth: IsAuthenticated
- Response 200: `{id, tenant, name, slug, active, created_at, updated_at}`
- Response 404: `{"detail": "Not found."}` (also returned if workspace belongs to another tenant)

### POST /api/workspaces/:id/activate/
- Auth: IsAuthenticated
- Request: (empty body)
- Response 200: `{id, tenant, name, slug, active, created_at, updated_at}` — the activated workspace
- Response 404: `{"detail": "Not found."}` (workspace not in user's tenant)
- Notes: Sets `request.user.active_workspace = <workspace>` and persists. Subsequent API requests will be filtered by the new active workspace via `TenantMiddleware`.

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
