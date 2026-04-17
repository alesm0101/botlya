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
- Notes: Sets `request.user.workspace = <workspace>` and persists. Subsequent API requests will be filtered by the new active workspace via `TenantMiddleware`.

---

## Auth (workspace-related fields)

The login (`POST /api/auth/login/`) and me (`GET /api/auth/me/`) endpoints return the following tenant/workspace fields in addition to the user's own data:

- `tenant_id`: integer or `null`
- `tenant_slug`: string or `null`
- `workspace_id`: integer or `null`
- `workspace_name`: string or `null`
- `workspace_slug`: string or `null`

`tenant_slug` is used by the frontend to build public URLs (e.g., `/p/<tenant_slug>/<workspace_slug>/services/<slug>`).

If the authenticated user has no `workspace` set but belongs to a tenant, the first active workspace of that tenant is auto-assigned and persisted.
