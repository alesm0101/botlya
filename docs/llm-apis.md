# Botlya API Reference Index

> Last updated: 2026-03-23

**Base URL:** `http://localhost:8000/api/`
**Auth:** Session-based (login via `/admin/`)
**Pagination:** PageNumberPagination, 20 items per page (except nested resources)
**Interactive docs:** Swagger UI `/api/docs/` | ReDoc `/api/redoc/` | OpenAPI schema `/api/schema/`

## API docs per module

- [Products API](../backend/products/llm-api.md) — Categories, Products, Product Images
- [Pages API](../backend/pages/llm-api.md) — Pages (hierarchical), Page Blocks
- [Blog API](../backend/blog/llm-api.md) — Post Categories, Posts, Featured, Latest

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
