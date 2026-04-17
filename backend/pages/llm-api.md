# Pages API Reference

> Last updated: 2026-04-17

## Pages

### GET /api/pages/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, title, slug, subtitle, parent, order, status, meta_title, meta_description, blocks: [{id, block_type, content, image, order, created_at, updated_at}], created_at, updated_at}]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}` or `{"detail": "You must belong to a tenant to access this resource."}`
- Notes: Paginated. Filtered by tenant. Includes nested blocks (read-only).

### POST /api/pages/
- Auth: IsTenantEditor
- Request: `{title, subtitle?, parent?, order?, status?, meta_title?, meta_description?}`
- Response 201: `{id, title, slug, subtitle, parent, order, status, meta_title, meta_description, blocks, created_at, updated_at}`
- Response 400: `{"title": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `slug` auto-generated from title. `tenant` auto-set. `status` defaults to `"draft"`. Valid values: `draft`, `active`, `archived`.

### GET /api/pages/:id/
- Auth: IsTenantViewer
- Response 200: Same as list item
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PUT/PATCH /api/pages/:id/
- Auth: IsTenantEditor
- Request: `{title?, subtitle?, parent?, order?, status?, meta_title?, meta_description?}`
- Response 200: Same as GET
- Response 400: `{"field": ["Error message."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/pages/:id/
- Auth: IsTenantAdmin
- Response 204: No content
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

---

## Page Blocks (nested)

### GET /api/pages/:page_id/blocks/
- Auth: IsTenantViewer
- Response 200: `[{id, block_type, content, image, order, created_at, updated_at}]`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: NOT paginated. Filtered by page's tenant.

### POST /api/pages/:page_id/blocks/
- Auth: IsTenantEditor
- Request: `{block_type (text|image|hero|gallery), content? (JSON), image? (file), order?}`
- Response 201: `{id, block_type, content, image, order, created_at, updated_at}`
- Response 400: `{"block_type": ["This field is required."]}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: `page` auto-set from URL. `content` defaults to `{}`.

### GET /api/pages/:page_id/blocks/:id/
- Auth: IsTenantViewer
- Response 200: `{id, block_type, content, image, order, created_at, updated_at}`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### PUT/PATCH /api/pages/:page_id/blocks/:id/
- Auth: IsTenantEditor
- Request: `{block_type?, content?, image?, order?}`
- Response 200: Same as GET
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/pages/:page_id/blocks/:id/
- Auth: IsTenantAdmin
- Response 204: No content
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`
