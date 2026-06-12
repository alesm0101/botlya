# Services API

## Endpoints

### Service Categories

#### GET /api/services/categories/
- Auth: session (IsTenantViewer+)
- Response 200: `[{id, workspace, name, slug, created_at, updated_at}]`

#### POST /api/services/categories/
- Auth: session (IsTenantEditor+)
- Body: `{name}`
- Response 201: `{id, workspace, name, slug, created_at, updated_at}`

#### PATCH /api/services/categories/:id/
- Auth: session (IsTenantEditor+)
- Body: `{name?}`
- Response 200: `{id, workspace, name, slug, created_at, updated_at}`

#### DELETE /api/services/categories/:id/
- Auth: session (IsTenantAdmin+)
- Response 204 (hard delete — categories have no trash)
- Response 409 `{code: "category_in_use", details: {count}}`: the category still has services (live or trashed) assigned; reassign or delete them first.

### Services

Services are pure bookable data: no blocks, no SEO fields. Presentation lives on a Page of `type="service"` linked to the service via `Page.linked_service`.

#### GET /api/services/
- Auth: session (IsTenantViewer+)
- Response 200: paginated `{count, next, previous, results: [{id, workspace, category, name, slug, subtitle, description, short_description, price, price_max, price_type, duration_minutes, buffer_minutes, capacity, status, locale, translation_group, auto_confirm, hero_image, availabilities, landing_page_id, created_at, updated_at}]}`
- `landing_page_id` is the id of the linked `type="service"` Page in the same locale (or null).

#### POST /api/services/
- Auth: session (IsTenantEditor+)
- Body: `{name, description?, short_description?, subtitle?, price?, price_max?, price_type?, duration_minutes?, buffer_minutes?, capacity?, status?, auto_confirm?, category?, locale?, translation_group?}`
- Response 201: service object

#### GET /api/services/:id/
- Auth: session (IsTenantViewer+)
- Response 200: service object (includes nested availabilities and landing_page_id)

#### PATCH /api/services/:id/
- Auth: session (IsTenantEditor+)
- Body: partial service fields
- Response 200: service object

#### DELETE /api/services/:id/
- Auth: session (IsTenantAdmin+)
- Response 204: Soft-delete. Sets `deleted_at` and cascades to translations atomically. Excluded from default queries; visible via the trash endpoint.

#### GET /api/services/trash/
- Auth: session (IsTenantViewer+)
- Response 200: list of soft-deleted services for the active workspace, ordered by `deleted_at DESC`. Same shape as a list item plus `deleted_at`.

#### POST /api/services/:id/restore/
- Auth: session (IsTenantEditor+)
- Body: `{override?: bool}` (default false)
- Response 200: service object. Clears `deleted_at` on the service and cascades the restore to its translations.
- Response 409 `{code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`: a translation slug was reused by live content while in the trash. Retry with `override: true` to auto-suffix the restored service's conflicting slugs; the live content keeps its URL.
- Response 404: not found or not soft-deleted.

#### DELETE /api/services/:id/permanent/
- Auth: session (IsTenantAdmin+)
- Response 204: real hard-delete. Only callable on a service that is already soft-deleted. FK CASCADE removes translations, availabilities, appointments; the `hero_image` file is deleted from storage on commit (core/files.py cleanup signals).
- Response 409: `{"error": "has_associations", "details": {"future_appointments": <count>, "linked_pages": [<id>...]}}` — service has future pending/confirmed appointments (blocking) and/or live linked landing pages (warning).
- Response 404: not found or not soft-deleted.

#### GET /api/services/:id/slots/?date=YYYY-MM-DD
- Auth: AllowAny
- Response 200: array of available time slots

#### GET /api/services/:id/translations/
- Auth: session (IsTenantViewer+)
- Response 200: `[{id, locale, name, slug}]` — all locale siblings sharing the same translation_group

#### POST /api/services/:id/translate/
- Auth: session (IsTenantEditor+)
- Body: `{locale, skip_translation?}` — target locale (must be in workspace.supported_locales); `skip_translation` clones without calling the translation provider
- Clones the service into a new record with the target locale, `status="draft"`, same `translation_group`, auto-generated slug from the (translated) name.
- Translates entity text fields: `name`, `subtitle`, `description`, `short_description`.
- Does NOT translate: `price`, `price_max`, `price_type`, `duration_minutes`, `buffer_minutes`, `capacity`, `category`, `auto_confirm`, `hero_image`.
- **Cascade clone landing Page**: if the source Service has a linked Page (`Page.linked_service=source AND locale=source.locale`), the Page is cloned too (translating its manual blocks) and linked to the new Service.
- Response 201: new service object
- Response 400: `{locale: "..."}` — missing, same as source, or not in supported_locales
- Response 409: `{error: "translation_exists", id: <existing_id>}` — target locale already has a service translation
- Response 502: `{error: "translation_failed", message: "..."}` — provider error; no DB writes happen

#### DELETE /api/services/:service_id/translations/:locale/
- Auth: session (IsTenantAdmin+)
- Response 204: Soft delete — the slug is released (conditional unique constraints only cover live rows), so the same locale/slug can be recreated. Recoverable via trash + restore.
- Response 400: `{"locale": "Cannot delete the workspace default_locale translation."}`

#### GET /api/services/:service_id/translations/trash/
- Auth: session (IsTenantViewer+)
- Response 200: array of soft-deleted translation objects for a LIVE service (newest first). Translations cascade-deleted with a trashed service appear in the service trash instead.

#### POST /api/services/:service_id/translations/:locale/restore/
- Auth: session (IsTenantAdmin+ — restore mirrors delete authority)
- Body: `{override?: bool}` (default false)
- Response 200: translation object. Clears `deleted_at` on the translation row.
- Response 409 `{code: "locale_conflict", detail}`: a live translation for the same locale was created after the delete — no override possible; delete the live one first.
- Response 409 `{code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`: the slug is now held by live content. Retry with `override: true` to restore with an auto-suffixed slug; the live row's URL is never touched.
- Response 404: service or translation not found, or translation is not soft-deleted.

### Public Endpoints

Public responses never expose internal ids. Navigation is by slug only. FK references are emitted as `*_slug` (and `*_name` for display where applicable).

#### GET /api/public/:tenant_slug/:workspace_slug/services/
- Auth: none (AllowAny)
- Returns only services with status=active
- Response 200: `[{name, slug, subtitle, short_description, price, price_max, price_type, duration_minutes, hero_image, category_slug, category_name}]`

#### GET /api/public/:tenant_slug/:workspace_slug/services/:slug/
- Auth: none (AllowAny)
- Returns only services with status=active
- Response 200: `{name, slug, subtitle, description, short_description, price, price_max, price_type, duration_minutes, buffer_minutes, capacity, locale, hero_image, category_slug, category_name, landing_page_slug, translations: [{locale, slug}]}`
- `landing_page_slug` points to the active landing Page (type="service") in the same locale, if any. The service-type landing is excluded from the public pages endpoint — consumers render it from the service detail response plus any `service_detail` block (which materializes the service inline).
- `translations` contains sibling locale versions (excluding the current) for hreflang / locale switcher.

#### GET /api/public/:tenant_slug/:workspace_slug/services/:slug/translations/
- Auth: none (AllowAny)
- Response 200: `[{locale, slug}]` — all locale siblings (including the current) for hreflang.

## Models

### ServiceCategory
- workspace (FK Workspace)
- name, slug
- unique_together: [workspace, slug]

### Service
- workspace (FK Workspace)
- category (FK ServiceCategory, nullable)
- name, slug, subtitle, description, short_description
- price, price_max (Decimal, nullable)
- price_type: fixed | from | free | range (optional)
- duration_minutes, buffer_minutes, capacity (nullable)
- status: draft | active | archived
- locale (default "es")
- translation_group (UUID)
- auto_confirm (bool)
- hero_image (ImageField)
- unique_together: [workspace, slug, locale] and [workspace, locale, translation_group]

**Removed in task 86c9d78n3**: `meta_title`, `meta_description`, `blocks` (ServiceBlock model dropped). SEO + presentation now live on the linked landing Page.
