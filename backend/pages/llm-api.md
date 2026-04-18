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

### GET /api/pages/:id/translations/
- Auth: IsTenantViewer
- Response 200: `[{id, locale, title, slug}]` — all locale siblings sharing the same translation_group

### POST /api/pages/:id/translate/
- Auth: IsTenantEditor
- Request: `{locale, skip_translation?}` — target locale (must be in workspace.supported_locales), `skip_translation` clones without calling the translation provider
- Clones the page + all blocks into a new record with the target locale, status=draft, same translation_group, auto-generated slug from (translated) title
- Translates text fields (`title`, `subtitle`, `description`, `short_description`, `meta_title`, `meta_description`) and block content (`text.body`, `hero.title/body/cta_label`, `gallery.caption`, `image.caption/alt`)
- Does NOT translate: `parent`, `order`, block images
- Response 201: new page object (with blocks)
- Response 400: `{locale: "..."}` — missing, same as source, or not in supported_locales
- Response 409: `{error: "translation_exists", id: <existing_id>}` — target locale already has a translation
- Response 502: `{error: "translation_failed", message: "..."}` — provider error (no DB writes happen)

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
