# Pages API Reference

> Last updated: 2026-04-21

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
- Response 204: No content. Soft-delete: sets `deleted_at` and cascades to translations, blocks, and block translations atomically. Row is excluded from default queries; visible via the trash endpoint.
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### GET /api/pages/trash/
- Auth: IsTenantViewer
- Response 200: list of soft-deleted pages for the active workspace, ordered by `deleted_at DESC`. Same shape as a list item plus `deleted_at`.

### POST /api/pages/:id/restore/
- Auth: IsTenantEditor
- Request: `{override?: bool}` (default false)
- Response 200: page object. Clears `deleted_at` on the page and cascades the restore to its translations, blocks, and block translations.
- Response 409 `{code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`: one of the page's translation slugs was reused by live content while in the trash. Retry with `override: true` to auto-suffix the restored page's conflicting slugs (`home` → `home-2`); the live content keeps its URL.
- Response 404: page not found, or page is not soft-deleted.

### DELETE /api/pages/:id/permanent/
- Auth: IsTenantAdmin
- Response 204: real hard-delete. Only callable on a page that is already soft-deleted. FK CASCADE removes translations, blocks, and block translations.
- Response 409: `{"error": "has_associations", "details": {"children": [<id>...], "linked_service": <id>}}` — page has live (non-deleted) children that must be moved or deleted first; or a service still references it as `linked_service` (warning).
- Response 404: page not found, or not soft-deleted.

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

### DELETE /api/pages/:page_id/translations/:locale/
- Auth: IsTenantAdmin
- Response 204: No content. Soft delete — the row keeps its data and the slug is released (conditional unique constraints only cover live rows), so the same locale/slug can be recreated. Recoverable via trash + restore below.
- Response 400: `{"locale": "Cannot delete the workspace default_locale translation."}`

### GET /api/pages/:page_id/translations/trash/
- Auth: IsTenantViewer
- Response 200: array of soft-deleted translation objects for a LIVE page (newest first). Translations cascade-deleted with a trashed page appear in the page trash instead.

### POST /api/pages/:page_id/translations/:locale/restore/
- Auth: IsTenantAdmin (restore mirrors delete authority)
- Request: `{override?: bool}` (default false)
- Response 200: translation object. Clears `deleted_at` on the translation row.
- Response 409 `{code: "locale_conflict", detail}`: a live translation for the same locale was created after the delete — no override possible; delete the live one first.
- Response 409 `{code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`: the slug is now held by live content. Retry with `override: true` to restore with an auto-suffixed slug (`home` → `home-2`); the live row's URL is never touched.
- Response 404: page or translation not found, or translation is not soft-deleted.

### POST /api/pages/:page_id/blocks/:id/clear-image/
- Auth: IsTenantEditor
- Response 200: block object with `image` cleared. The previous file is deleted from storage once the save commits (core/files.py cleanup signals — ticket 86ca8a8rk).
- Response 404: `{"detail": "Not found."}`

### DELETE /api/pages/:page_id/blocks/:id/
- Auth: IsTenantAdmin
- Response 204: No content. Soft delete — cascades to the block's translations; recoverable via the blocks trash + restore below.
- Response 403: `{"detail": "You do not have permission to perform this action."}`
- Response 404: `{"detail": "Not found."}`

### DELETE /api/pages/:page_id/blocks/:block_id/translations/:locale/
- Auth: IsTenantAdmin
- Response 204: No content. Soft delete (the same locale can be recreated afterwards).
- Response 400: `{"locale": "Cannot delete the workspace default_locale translation."}`

### GET /api/pages/:page_id/blocks/:block_id/translations/trash/
- Auth: IsTenantViewer
- Response 200: array of soft-deleted block translations (newest first).

### POST /api/pages/:page_id/blocks/:block_id/translations/:locale/restore/
- Auth: IsTenantAdmin (restore mirrors delete authority)
- Response 200: block translation object. Block translations have no slug — the only conflict is a live row for the same locale.
- Response 409 `{code: "locale_conflict", detail}`: a live translation for the same locale exists; delete it first.
- Response 404: page/block not found, or translation not soft-deleted.

### GET /api/pages/:page_id/blocks/trash/
- Auth: IsTenantViewer
- Response 200: array of soft-deleted blocks of a LIVE page (with their translations), newest first.

### POST /api/pages/:page_id/blocks/:id/restore/
- Auth: IsTenantAdmin
- Response 200: block object. Clears `deleted_at` and cascades the restore to the block's translations. Blocks have no slug, so there is no conflict flow.
- Response 404: page not found / not live, or block not soft-deleted.

## Gallery Images (nested under gallery blocks)

All endpoints below require `block.block_type == "gallery"`; otherwise 400 with `{"block": "Gallery images are only allowed on gallery blocks."}`.

### GET /api/pages/:page_id/blocks/:block_id/gallery-images/
- Auth: IsTenantViewer
- Response 200: `[{id, image, external_url, order, is_cover, translations: [{id, locale, alt, caption, ...}], created_at, updated_at}]`
- Notes: NOT paginated. Ordered by `is_cover DESC, order ASC`.

### POST /api/pages/:page_id/blocks/:block_id/gallery-images/
- Auth: IsTenantEditor
- Request (multipart for file upload): `{image (file), order?, is_cover?}` OR (JSON for external URL): `{external_url, order?, is_cover?}`.
- Exactly one of `image` / `external_url` must be provided (400 if both or neither).
- Setting `is_cover=true` demotes any prior cover row in the same block atomically.
- Response 201: same shape as list entries.

### PATCH /api/pages/:page_id/blocks/:block_id/gallery-images/:id/
- Auth: IsTenantEditor
- Request: `{order?, is_cover?, external_url?}` (image replacement requires multipart).
- Response 200: updated entry.

### DELETE /api/pages/:page_id/blocks/:block_id/gallery-images/:id/
- Auth: IsTenantAdmin
- Response 204. Row removed; the stored file is deleted from storage once the transaction commits (core/files.py cleanup signals — ticket 86ca8a8rk).

### POST /api/pages/:page_id/blocks/:block_id/gallery-images/reorder/
- Auth: IsTenantEditor
- Request: `{"items": [{"id": "<uuid>", "order": <int>}, ...]}`.
- Validates all ids belong to the block (400 otherwise).
- Response 200: updated list (same shape as the list endpoint).

### GET /api/pages/:page_id/blocks/:block_id/gallery-images/:image_id/translations/
- Auth: IsTenantViewer
- Response 200: `[{id, locale, alt, caption, ...}]`.

### POST /api/pages/:page_id/blocks/:block_id/gallery-images/:image_id/translations/
- Auth: IsTenantEditor
- Request: `{locale, alt?, caption?}`.
- 400 if a translation for `locale` already exists.

### PATCH /api/pages/:page_id/blocks/:block_id/gallery-images/:image_id/translations/:locale/
- Auth: IsTenantEditor
- Request: `{alt?, caption?}`.
- Response 200: updated translation.

---

## Public Endpoints

Public responses never expose internal ids. Navigation is by slug only. FK references are emitted as `*_slug`. Service-type pages are NOT returned — fetch the service via `/services/<slug>/` instead; its `service_detail` blocks materialize the linked service inline.

### GET /api/public/:tenant_slug/:workspace_slug/[:locale/]pages/
- Auth: none (AllowAny)
- Returns only active pages with `type="page"` (service-type landings are excluded).
- Response 200: `[{type, title, slug, subtitle, short_description, locale, parent_slug}]`
- If `:locale` is omitted, falls back to workspace `default_locale`.

### GET /api/public/:tenant_slug/:workspace_slug/[:locale/]pages/:slug/
- Auth: none (AllowAny)
- Returns only active pages with `type="page"`.
- Response 200: `{type, title, slug, subtitle, description, short_description, locale, meta_title, meta_description, parent_slug, linked_service_slug, blocks: [{block_type, content, image, order}], translations: [{locale, slug}]}`
- 404 for `type="service"` slugs.
- Dynamic-block content is rewritten id→slug at serialization time:
  - `service_list.content.category_id` → `category_slug` (null if missing).
  - `booking.content.service_id` → `service_slug` (null if missing).
  - `service_detail.content.service` is materialized inline: `{slug, name, subtitle, short_description, price, price_max, price_type, duration_minutes, hero_image}`.
  - `gallery.content.images` is materialized from `PageBlockGalleryImage` rows as `[{url, external_url, alt, caption, is_cover, order}]`. alt/caption fall back to the workspace default locale when missing for the requested locale.

### GET /api/public/:tenant_slug/:workspace_slug/pages/:slug/translations/
- Auth: none (AllowAny)
- Response 200: `[{locale, slug}]` — all locale siblings (including the current) for hreflang.
