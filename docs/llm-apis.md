# Botlya API Reference Index

> Last updated: 2026-04-16

**Base URL:** `http://localhost:8000/api/`
**Auth:** Session-based (login via `/admin/`)
**Pagination:** PageNumberPagination, 20 items per page (except nested resources)
**Interactive docs:** Swagger UI `/api/docs/` | ReDoc `/api/redoc/` | OpenAPI schema `/api/schema/`

## API docs per module

- [Products API](../backend/products/llm-api.md) — Categories, Products, Product Images
- [Pages API](../backend/pages/llm-api.md) — Pages (hierarchical), Page Blocks
- [Blog API](../backend/blog/llm-api.md) — Post Categories, Posts, Featured, Latest
- [Billing API](../backend/billing/llm-api.md) — Plans, Subscription, API Keys, Rate Limiting
- [Services API](../backend/services/llm-api.md) — ServiceCategories, Services, ServiceBlocks, Public Services
- [Bookings API](../backend/bookings/llm-api.md) — Availability, Overrides, Appointments, Slots, Public Booking
- [Core API](../backend/core/llm-api.md) — Audit Log
- [Team API](../backend/team/llm-api.md) — Members, Invites, ownership rules

## Staff Bypass

Django staff users (`is_staff=True`) without a tenant can access all API endpoints:
- **GET**: returns data from ALL tenants (no filter), or filter by `?tenant=<id>`
- **POST/PUT/PATCH**: requires `?tenant=<id>` query param (400 if missing)
- **DELETE**: requires `?tenant=<id>` query param
- Non-staff users without a tenant still get 403
- Staff vs superuser: both get this bypass, but only **superusers** may change identity (a user's email or password in the admin) or ownership (promote/demote/invite/remove tenant owners, TenantMembership in the admin). Plain staff: 403 on owner changes in `/api/team/...` (`owner_remove_forbidden`, `owner_invite_admin_forbidden`).
- Impersonation (django-hijack): identity and ownership endpoints (change password, email change, 2FA setup/confirm/disable/regenerate, tenant 2FA policy, owner promotion/invite/resend/removal) return `403 {"code": "hijacked_session"}`.

## Permission Levels

| Permission | Roles allowed | Used for |
|---|---|---|
| IsTenantViewer | superadmin, admin, editor, viewer | Read (GET) |
| IsTenantEditor | superadmin, admin, editor | Create/Update (POST, PUT, PATCH) |
| IsTenantAdmin | superadmin, admin | Delete (DELETE) |
| IsSuperAdmin | platform staff (no tenant) | Platform management |

## Auto-assigned Fields

| Field | Value | Where |
|---|---|---|
| `tenant` | `request.tenant` (from middleware) | All tenant-scoped creates |
| `slug` | `slugify(name)` or `slugify(title)` | Categories, Products, Pages, Posts |
| `author` | `request.user` | Post creation only |
| `product` | From URL `:product_id` | ProductImage creation |
| `page` | From URL `:page_id` | PageBlock creation |
| `service` | From URL `:service_id` | ServiceBlock creation |
