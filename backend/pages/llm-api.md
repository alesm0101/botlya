# Pages API Reference

> Last updated: 2026-04-17

## Pages

### GET /api/pages/
- Auth: IsTenantViewer
- Response 200: `{count, next, previous, results: [{id, type, linked_service, title, slug, subtitle, description, short_description, parent, order, status, locale, translation_group, meta_title, meta_description, blocks: [{id, block_type, content, image, order, created_at, updated_at}], created_at, updated_at, deleted_at}]}`
- Response 403: `{"detail": "..."}`
- Notes: Paginated. Filtered by tenant + locale (workspace default unless `?locale=` provided). Includes nested blocks (read-only).

### POST /api/pages/
- Auth: IsTenantEditor
- Request: `{title, type?, linked_service?, subtitle?, description?, short_description?, parent?, order?, status?, locale?, meta_title?, meta_description?}`
- Response 201: page object.
- Validation:
  - `type="service"` requires `linked_service` (400 `{"linked_service": "..."}` otherwise).
  - `linked_service` must belong to the same workspace and locale.
  - At most one `type="service"` Page per `(linked_service, locale)` — enforced by partial unique constraint.
- Response 400: `{"title": ["This field is required."]}` or linked_service errors.
- Notes: `slug` auto-generated from title. `workspace` auto-set. `status` defaults to `draft`. `type` defaults to `page`. Valid `type`: `page`, `service`.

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
- Request: `{locale, skip_translation?}` — target locale (must be in workspace.supported_locales); `skip_translation` clones without calling the translation provider.
- Clones the page + all blocks into a new record with the target locale, `status="draft"`, same `translation_group`, auto-generated slug from (translated) title.
- Translates entity text fields (`title`, `subtitle`, `description`, `short_description`, `meta_title`, `meta_description`) and manual block content:
  - `text.body`
  - `image.caption/alt`
  - `hero.title/body/cta_label`
  - `gallery.caption`
  - `highlights.items[].title/description`
  - `faq.items[].question/answer`
  - `testimonials.items[].text/author`
  - `cta.title/body/cta_label`
- Dynamic blocks (`booking`, `service_list`, `service_detail`) have no translatable content — they resolve their data from linked services at render time.
- Does NOT translate: `parent`, `order`, `type`, block images.
- **type="service" constraint**: if the source page has `type="service"` with a `linked_service`, the target-locale translation of that service must already exist (same `translation_group`, target locale). Otherwise → 409 `linked_service_not_translated`. Translate the linked service first.
- Response 201: new page object (with blocks).
- Response 400: `{locale: "..."}` — missing, same as source, or not in supported_locales.
- Response 409: `{error: "translation_exists"}` — target locale already has a translation; OR `{error: "linked_service_not_translated"}` — see above.
- Response 502: `{error: "translation_failed", message: "..."}` — provider error (no DB writes).

---

## Page Blocks (nested)

### GET /api/pages/:page_id/blocks/
- Auth: IsTenantViewer
- Response 200: `[{id, block_type, content, image, order, created_at, updated_at}]`
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Notes: NOT paginated. Filtered by page's tenant.

### POST /api/pages/:page_id/blocks/
- Auth: IsTenantEditor
- Request: `{block_type, content? (JSON), image? (file), order?}`
- Valid `block_type` values: `text`, `image`, `hero`, `gallery`, `highlights`, `faq`, `testimonials`, `cta`, `booking`, `service_list`, `service_detail`.
- Server-side validation: `service_detail` is only valid on Pages with `type="service"`.
- Response 201: `{id, block_type, content, image, order, created_at, updated_at}`
- Response 400: `{"block_type": ["This field is required."]}` or type constraint violations.
- Notes: `page` auto-set from URL. `content` defaults to `{}`. Dynamic blocks (`booking`, `service_list`, `service_detail`) resolve their data server-side on public GETs.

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
