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
- Response 204

### Services

#### GET /api/services/
- Auth: session (IsTenantViewer+)
- Response 200: paginated `{count, next, previous, results: [{id, workspace, category, name, slug, description, price, duration_minutes, buffer_minutes, capacity, status, auto_confirm, hero_image, meta_title, meta_description, availabilities, blocks, created_at, updated_at}]}`

#### POST /api/services/
- Auth: session (IsTenantEditor+)
- Body: `{name, description?, price?, duration_minutes, buffer_minutes?, capacity?, status?, auto_confirm?, category?, meta_title?, meta_description?}`
- Response 201: service object

#### GET /api/services/:id/
- Auth: session (IsTenantViewer+)
- Response 200: service object (includes nested availabilities and blocks)

#### PATCH /api/services/:id/
- Auth: session (IsTenantEditor+)
- Body: partial service fields
- Response 200: service object

#### DELETE /api/services/:id/
- Auth: session (IsTenantAdmin+)
- Response 204

#### GET /api/services/:id/slots/?date=YYYY-MM-DD
- Auth: AllowAny
- Response 200: array of available time slots

#### GET /api/services/:id/translations/
- Auth: session (IsTenantViewer+)
- Response 200: `[{id, locale, name, slug}]` — all locale siblings sharing the same translation_group

#### POST /api/services/:id/translate/
- Auth: session (IsTenantEditor+)
- Body: `{locale, skip_translation?}` — target locale (must be in workspace.supported_locales), `skip_translation` clones without calling the translation provider
- Clones the service + all blocks into a new record with the target locale, status=draft, same translation_group, auto-generated slug from (translated) name
- Translates text fields (`name`, `subtitle`, `description`, `short_description`, `meta_title`, `meta_description`) and block content (`hero.title/body/cta_label`, `text.body`, `gallery.caption`, `highlights.items[].title/description`, `booking_cta.title/description/cta_label`, `faq.items[].question/answer`, `testimonials.items[].text/author`)
- Does NOT translate: `price`, `price_max`, `price_type`, `duration_minutes`, `buffer_minutes`, `capacity`, `category`, `auto_confirm`, `hero_image`, block images
- Response 201: new service object (with blocks)
- Response 400: `{locale: "..."}` — missing, same as source, or not in supported_locales
- Response 409: `{error: "translation_exists", id: <existing_id>}` — target locale already has a translation
- Response 502: `{error: "translation_failed", message: "..."}` — provider error (no DB writes happen)

### Service Blocks

#### GET /api/services/:id/blocks/
- Auth: session (IsTenantViewer+)
- Response 200: `[{id, block_type, content, image, order, created_at, updated_at}]`

#### POST /api/services/:id/blocks/
- Auth: session (IsTenantEditor+)
- Body: `{block_type, content?, order?}` (JSON) or FormData with image
- Block types: hero, text, gallery, highlights, booking_cta, faq, testimonials
- Response 201: block object

#### PATCH /api/services/:id/blocks/:block_id/
- Auth: session (IsTenantEditor+)
- Body: partial block fields (JSON or FormData)
- Response 200: block object

#### DELETE /api/services/:id/blocks/:block_id/
- Auth: session (IsTenantAdmin+)
- Response 204

### Public Endpoints

#### GET /api/public/:tenant_slug/:workspace_slug/services/
- Auth: none (AllowAny)
- Returns only services with status=active
- Response 200: `[{id, name, slug, description, price, duration_minutes, hero_image, category, category_name}]`

#### GET /api/public/:tenant_slug/:workspace_slug/services/:slug/
- Auth: none (AllowAny)
- Returns only services with status=active
- Response 200: `{id, name, slug, description, price, duration_minutes, buffer_minutes, capacity, hero_image, meta_title, meta_description, category, category_name, blocks}`

## Models

### ServiceCategory
- workspace (FK Workspace)
- name, slug
- unique_together: [workspace, slug]

### Service
- workspace (FK Workspace)
- category (FK ServiceCategory, nullable)
- name, slug, description
- price (Decimal, nullable)
- duration_minutes, buffer_minutes, capacity
- status: draft | active | archived
- auto_confirm (bool)
- hero_image (ImageField)
- meta_title, meta_description
- unique_together: [workspace, slug]

### ServiceBlock
- service (FK Service, cascade)
- block_type: hero | text | gallery | highlights | booking_cta | faq | testimonials
- content (JSONField)
- image (ImageField)
- order (int)
