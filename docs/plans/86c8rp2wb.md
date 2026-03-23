# Plan: API app - REST endpoints for all modules

**Task ID:** 86c8rp2wb
**Branch:** 86c8rp2wb/api-endpoints
**Status:** IMPLEMENTED

## Summary

Create the `api` app centralizing all DRF serializers, viewsets, and URL routing. Covers products, pages, and blog modules. All viewsets use `TenantViewSetMixin` for tenant isolation. Permissions: viewers can read, editors can create/update, admins can delete. Includes drf-spectacular for auto-generated OpenAPI/Swagger docs.

## Steps

1. **Create `api` app** — serializers, viewsets, urls, apps.py, tests
2. **Add DRF settings** to `config/settings.py` — default pagination, default permission, default authentication
3. **Implement serializers**:
   - Products: `CategorySerializer`, `ProductSerializer` (nested images read), `ProductImageSerializer`
   - Pages: `PageSerializer` (nested blocks read), `PageBlockSerializer`
   - Blog: `PostCategorySerializer`, `PostSerializer`
4. **Implement viewsets** (all using `TenantViewSetMixin`):
   - `CategoryViewSet` — CRUD, IsTenantViewer (read) / IsTenantEditor (write)
   - `ProductViewSet` — CRUD, IsTenantViewer / IsTenantEditor
   - `ProductImageViewSet` — nested under product, IsTenantEditor
   - `PageViewSet` — CRUD, IsTenantViewer / IsTenantEditor
   - `PageBlockViewSet` — nested under page, IsTenantEditor
   - `PostCategoryViewSet` — CRUD, IsTenantViewer / IsTenantEditor
   - `PostViewSet` — CRUD, IsTenantViewer / IsTenantEditor, custom actions: `featured`, `latest`
5. **Configure URL routing** — DRF routers with nested routes
6. **Wire up in `config/urls.py`** — `path("api/", include("api.urls"))`
7. **Add `api` to INSTALLED_APPS**
8. **Install and configure drf-spectacular** — OpenAPI 3.0 schema, Swagger UI (`/api/docs/`), ReDoc (`/api/redoc/`)
9. **Add tests** — for serializers and viewset CRUD + tenant isolation + permissions

## URL Structure

```
/api/products/categories/          GET, POST
/api/products/categories/<id>/     GET, PUT, PATCH, DELETE
/api/products/                     GET, POST
/api/products/<id>/                GET, PUT, PATCH, DELETE
/api/products/<id>/images/         GET, POST
/api/products/<id>/images/<id>/    GET, PUT, PATCH, DELETE

/api/pages/                        GET, POST
/api/pages/<id>/                   GET, PUT, PATCH, DELETE
/api/pages/<id>/blocks/            GET, POST
/api/pages/<id>/blocks/<id>/       GET, PUT, PATCH, DELETE

/api/blog/categories/              GET, POST
/api/blog/categories/<id>/         GET, PUT, PATCH, DELETE
/api/blog/posts/                   GET, POST
/api/blog/posts/<id>/              GET, PUT, PATCH, DELETE
/api/blog/posts/featured/          GET (published + featured)
/api/blog/posts/latest/            GET (latest published)

/api/schema/                       GET (OpenAPI 3.0 schema)
/api/docs/                         Swagger UI
/api/redoc/                        ReDoc
```

## Permission Strategy

- **Read (GET, HEAD, OPTIONS):** `IsTenantViewer` (any tenant member)
- **Create/Update (POST, PUT, PATCH):** `IsTenantEditor`
- **Delete (DELETE):** `IsTenantAdmin`

## Files to create/modify

- `backend/api/__init__.py` (new)
- `backend/api/apps.py` (new)
- `backend/api/serializers.py` — All serializers (new)
- `backend/api/viewsets.py` — All viewsets (new)
- `backend/api/urls.py` — Router config (new)
- `backend/api/tests/__init__.py` (new)
- `backend/api/tests/test_products_api.py` (new)
- `backend/api/tests/test_pages_api.py` (new)
- `backend/api/tests/test_blog_api.py` (new)
- `backend/config/settings.py` — Add api to INSTALLED_APPS + DRF settings
- `backend/config/urls.py` — Include api.urls

## Dependencies

- `drf-nested-routers` — for nested routes (products/<id>/images/, pages/<id>/blocks/)
- `drf-spectacular` — OpenAPI 3.0 schema generation, Swagger UI, ReDoc

## Risks / Considerations

- Nested viewsets (images, blocks) need to filter by parent object AND tenant
- Post `featured` and `latest` actions filter by status=published
- Post.author auto-set to request.user on create
- PageBlock and ProductImage don't inherit TenantMixin — tenant filtering is via parent FK
