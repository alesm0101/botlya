# Products API Reference

> Last updated: 2026-04-17

## Categories

### GET /api/products/categories/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, name, slug, created_at, updated_at}]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}` or `{"detail": "You must belong to a tenant to access this resource."}`
- Notes: Paginated. Filtered by tenant.

### POST /api/products/categories/
- Auth: IsTenantEditor
- Request: `{name}`
- Response 201: `{id, name, slug, created_at, updated_at}`
- Response 400: `{"name": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `slug` auto-generated from name. `tenant` auto-set.

### GET /api/products/categories/:id/
- Auth: IsTenantViewer
- Response 200: `{id, name, slug, created_at, updated_at}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PUT/PATCH /api/products/categories/:id/
- Auth: IsTenantEditor
- Request: `{name}`
- Response 200: `{id, name, slug, created_at, updated_at}`
- Response 400: `{"name": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/products/categories/:id/
- Auth: IsTenantAdmin
- Response 204: No content (hard delete — categories have no trash)
- Response 409: `{code: "category_in_use", details: {count}}` — the category still has products (live or trashed) assigned; reassign or delete them first.
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

---

## Products

### GET /api/products/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, category, name, slug, price, stock, description, status, images: [{id, image, alt_text, order, is_cover, created_at, updated_at}], created_at, updated_at}]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}` or `{"detail": "You must belong to a tenant to access this resource."}`
- Notes: Paginated. Filtered by tenant. Includes nested images (read-only).

### POST /api/products/
- Auth: IsTenantEditor
- Request: `{category?, name, price, stock?, description?, status?}`
- Response 201: `{id, category, name, slug, price, stock, description, status, images, created_at, updated_at}`
- Response 400: `{"name": ["This field is required."], "price": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `slug` auto-generated from name. `tenant` auto-set. `stock` defaults to 0. `status` defaults to `"draft"`. Valid values: `draft`, `active`, `archived`.

### GET /api/products/:id/
- Auth: IsTenantViewer
- Response 200: `{id, category, name, slug, price, stock, description, status, images, created_at, updated_at}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PUT/PATCH /api/products/:id/
- Auth: IsTenantEditor
- Request: `{category?, name?, price?, stock?, description?, status?}`
- Response 200: Same as GET
- Response 400: `{"field": ["Error message."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/products/:id/
- Auth: IsTenantAdmin
- Response 204: No content. Soft delete — sets `deleted_at` and cascades to translations atomically; excluded from default queries, visible via the trash endpoint.
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### GET /api/products/trash/
- Auth: IsTenantViewer
- Response 200: list of soft-deleted products for the active workspace, ordered by `deleted_at DESC`.

### POST /api/products/:id/restore/
- Auth: IsTenantAdmin
- Request: `{override?: bool}` (default false)
- Response 200: product object. Clears `deleted_at` and cascades the restore to its translations.
- Response 409 `{code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`: a translation slug was reused by live content while in the trash. Retry with `override: true` to auto-suffix the restored product's conflicting slugs; the live content keeps its URL.
- Response 404: not found or not soft-deleted.

### DELETE /api/products/:id/permanent/
- Auth: IsTenantAdmin
- Response 204: real hard-delete. Only callable on a product that is already soft-deleted. FK CASCADE removes translations and images; the image files are deleted from storage on commit (cleanup signals).
- Response 404: not found or not soft-deleted.

### Product translations lifecycle
- `DELETE /api/products/:product_id/translations/:locale/` — Auth IsTenantAdmin. Soft delete (slug released; same locale/slug recreatable afterwards). 400 when targeting the workspace `default_locale` translation.
- `GET /api/products/:product_id/translations/trash/` — Auth IsTenantViewer. Soft-deleted translations of a LIVE product.
- `POST /api/products/:product_id/translations/:locale/restore/` — Auth IsTenantAdmin (restore mirrors delete authority). Body `{override?: bool}`. 409 `locale_conflict` (no override) when a live row exists for the locale; 409 `slug_conflict` + retry with `override: true` re-slugs the restored row.

---

## Product Images (nested)

### GET /api/products/:product_id/images/
- Auth: IsTenantViewer
- Response 200: `[{id, image, alt_text, order, is_cover, created_at, updated_at}]`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: NOT paginated. Filtered by product's tenant.

### POST /api/products/:product_id/images/
- Auth: IsTenantEditor
- Request: `{image (file), alt_text?, order?, is_cover?}`
- Response 201: `{id, image, alt_text, order, is_cover, created_at, updated_at}`
- Response 400: `{"image": ["No file was submitted."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `product` auto-set from URL.

### GET /api/products/:product_id/images/:id/
- Auth: IsTenantViewer
- Response 200: `{id, image, alt_text, order, is_cover, created_at, updated_at}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PUT/PATCH /api/products/:product_id/images/:id/
- Auth: IsTenantEditor
- Request: `{image?, alt_text?, order?, is_cover?}`
- Response 200: Same as GET
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/products/:product_id/images/:id/
- Auth: IsTenantAdmin
- Response 204: No content. The stored file is deleted from storage once the transaction commits (core/files.py cleanup signals — ticket 86ca8a8rk).
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`
