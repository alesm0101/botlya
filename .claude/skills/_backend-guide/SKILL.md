---
description: Botlya Django backend conventions (tests, UUID models, tenant mixins, staff vs superuser, public API, multilingual content, Swagger). Use when writing or reviewing backend Python code.
paths: "backend/**/*.py"
---

# Backend Guide

## Testing

- Every new model, view, serializer and middleware MUST have corresponding tests.
- Use Django's `TestCase` for tests that depend on the database and `SimpleTestCase` for unit tests.
- Test files go in a `tests/` directory inside each app (e.g., `tenants/tests/test_models.py`).
- Use factories or `setUp` methods to create test data — avoid fixtures.
- Run tests with: `docker compose exec backend python manage.py test`

## Code conventions

- Use Django class-based views and DRF ViewSets.
- All models that belong to a tenant MUST inherit from `TenantMixin` (from `core.mixins`).
- All models SHOULD inherit from `TimeStampedMixin` unless there is a specific reason not to.
- Every model MUST declare `id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)` as its first field (import `uuid`). Don't rely on Django's default `BigAutoField` — we use UUIDs by default so admin URLs aren't enumerable and to eliminate count leakage via sequential ids. FKs to other local models auto-resolve to UUID without declaring anything extra.
- If a model needs a human-readable identifier, add a separate `slug = models.SlugField(...)`. The slug is the navigable identifier in the public API; the UUID only appears in admin.
- Register all models in `admin.py`.

## Staff vs superuser

- Criterion: **identity (email, password) and ownership (who owns a tenant) are reserved for superusers; everything operational remains available to staff.**
- Every new action that changes ANOTHER user's email or password, or that creates/removes ownership (`TenantMembership.is_owner`, invitations as owner), MUST require `is_superuser` (or being the tenant's legitimate owner in the SPA flows). `is_staff` is not enough.
- Operational things (content of any tenant, hijack of non-staff, per-workspace roles, creating users without ownership) can use `is_staff`.
- In the admin: `core.admin_mixins.SuperuserOnlyWriteMixin` for ownership/permission models and for per-user identity records (only superusers add, edit or delete — revoking identity is also identity). If the identity model hangs off the user (cascade), add it to `accounts.admin._identity_models()` so staff can still delete regular users. If a third-party app that links identity to a user is added (emails, social accounts, 2FA, personal API keys), register it with this mixin.
- Hijack is support only: every new endpoint that changes identity or ownership MUST reject impersonated sessions with `core.hijack.is_hijacked(request)` → `hijacked_forbidden_response()`.
- Anonymous endpoints that POST (login, tokens, invitations, reset…) use `permission_classes([CsrfEnforced])` (`core.csrf`), never bare `AllowAny`: DRF doesn't enforce CSRF without an authenticated session (login CSRF).
- Single-use tokens in links (2FA, activations) go in the URL fragment (`#token=…`), never in the query string, and are consumed when used.
- Admins with `SuperuserOnlyWriteMixin` don't offer custom actions to staff (admin actions don't go through `has_change_permission`) and hide secret fields (`secret_fields`).
- Before implementing a permissions change, list ALL the paths that touch the same data (own admin, third-party admins, API, SPA, hijack, signals) and cover them with tests per role (superuser / staff / owner / member).
- Detail and rationale: `docs/ARCHITECTURE.md` → "Staff vs superuser".

## Public API (unauthenticated endpoints)

- **Never expose internal ids** in public responses. Strip `id` at the resource level and at the block/nested level.
- **Never expose users' personal data** (first name, last name, email, username) in public or API-key responses. If a public endpoint needs an author signature, add an explicit, opt-in field (e.g. a `byline` the author defines) in the public serializer; don't reuse `author_name` (which returns `null` without an authenticated session).
- Navigable FKs are emitted as `*_slug` (and optionally `*_name` for display): e.g. `category_slug`, `linked_service_slug`, `parent_slug`, `landing_page_slug`.
- Internal tenant/workspace fields (`workspace`, `tenant_id`, `translation_group`) do NOT go in public payloads.
- For JSON content that references other entities by id (dynamic blocks: `service_list.category_id`, `booking.service_id`, etc.), rewrite id→slug in `SerializerMethodField.get_content()` at serialization time. The DB stores ids (source of truth); only the public response is translated.
- Translations across locales: include `translations: [{locale, slug}]` inline in the detail (saves a round-trip) in addition to the dedicated `/translations/` endpoint for hreflang.

## Multilingual content (Option B)

- Translatable fields (name/title/slug/description/etc.) live in `<Entity>Translation` tables, NEVER in the canonical entity.
- The canonical entity only stores data shared across languages: FKs (category, parent, linked_service), physical fields (price, stock, duration, capacity, hero_image), global state (status, featured, auto_confirm).
- Unique constraint on translations: `(workspace, locale, slug)` + `(parent_fk, locale)`. Slug indexable per locale for SEO-friendly URLs.
- Nested endpoints: `<parent>/<id>/translations/` for translation CRUD, `lookup_field="locale"` (e.g. `/api/pages/abc/translations/es/`).
- The `workspace.default_locale` translation CANNOT be deleted (400 validation error).
- Blocks in `PageBlock` (canonical) + `PageBlockTranslation` (content per locale). Field `enabled_locales = ArrayField` on the canonical: empty = all the workspace's supported locales; specific list = only those locales.
- Public API returns a flattened payload for the requested locale. Fallback to `workspace.default_locale` when a block's translation is missing → exposed in the response's `fallback_locales: {block_id: fallback_locale}`.

## API / Swagger

- Endpoints with `@api_view` (function-based views) do NOT show up automatically in Swagger.
- They MUST have `drf_spectacular`'s `@extend_schema` to document request, responses and tags.
- ViewSets show up automatically in Swagger; they don't need `@extend_schema` except to customize.
