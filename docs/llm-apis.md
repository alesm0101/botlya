# Botlya API Reference Index

> Last updated: 2026-04-16

**Base URL:** `http://localhost:8000/api/`
**Auth:** Session-based (SPA login, see the Auth & 2FA API; anonymous POSTs need the CSRF token)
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
- [Auth & 2FA API](../backend/api/llm-api-auth.md) — Login, OTP, CSRF, 2FA setup/activation, email change, password

## Staff Bypass

Django staff users (`is_staff=True`) without a tenant can access all API endpoints:
- With an **active workspace** (activated via `POST /api/workspaces/<id>/activate/`, as the SPA does), workspace-scoped endpoints are scoped to it like for any user; the rules below apply when staff have none.
- **GET**: returns data from ALL tenants (no filter), or filter by `?tenant=<id>`
- **POST/PUT/PATCH**: requires `?tenant=<id>` query param (400 if missing)
- **DELETE**: requires `?tenant=<id>` query param
- Non-staff users without a tenant still get 403
- Staff vs superuser: both get this bypass, but only **superusers** may change identity (a user's email or password in the admin) or ownership (promote/demote/invite/remove tenant owners, TenantMembership in the admin). Plain staff: 403 on owner changes in `/api/team/...` (`owner_promote_forbidden` on PATCH / invite create, `owner_invite_admin_forbidden` on resend, `owner_remove_forbidden` on delete).
- Impersonation (django-hijack): identity and ownership endpoints (change password, email change request/resend/confirm, 2FA setup/confirm/disable/regenerate, tenant 2FA policy, session revocation, owner promotion/invite/resend/removal, accepting any invite, logging in, cancelling a pending email change) return `403 {"code": "hijacked_session"}`.
- Staff/superuser accounts are protected in `/api/team/members/`: only superusers (or the account itself) can change their roles/memberships (`403 {"code": "protected_account"}`).
- Error responses that the SPA translates carry a stable `code` (e.g. `hijacked_session`, `protected_account`, `owner_*_forbidden`, `invite_pending_exists`, `email_in_use`, `email_non_ascii`, `email_invalid`, `email_unchanged`, `staff_2fa_required`, `invalid_credentials`, `invalid_otp`, `locked`, `required`, `current_password_invalid`, `token_invalid`, `reauth_required`, `csrf_failed`, `setup_not_started`, `setup_burned`, `activation_limit`, `two_factor_already_enabled`, `two_factor_not_enabled`, `tenant_2fa_required`, `member_exists`, `email_in_use`, `workspace_inactive`, `workspace_limit`, `tenant_inactive`; success code `staff_2fa_email_sent`; the full list the SPA translates is `CODE_MESSAGES` in `frontend/src/shared/api/client.ts`); clients should branch on `code`, not on the English text.
- allauth's HTML pages are not exposed; `/accounts/` only serves Google OAuth (`/accounts/google/login/`, `/accounts/google/login/callback/`).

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
