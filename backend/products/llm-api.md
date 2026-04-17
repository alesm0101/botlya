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
- Response 204: No content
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
- Response 204: No content
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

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
- Response 204: No content
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`
