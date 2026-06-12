# Plan: FEAT — Image upload for `gallery` blocks (PageBlockGalleryImage)

**Task ID:** 86c9h1ymp
**Branch:** `86c9h1ymp/gallery-image-upload`
**Status:** IMPLEMENTED

## Final scope (post-adversarial review)

This plan was written before 7 rounds of adversarial review surfaced
additional security, correctness, and observability issues. The list below
reflects what actually shipped — not what the original plan called for.

### Migrations (6, not 2)
- `0007_pageblockgalleryimage_and_more` — the new models
- `0008_migrate_gallery_urls` — path-traversal-safe + `noop` reverse +
  legacy URL allowlist (http/https only via `URLValidator`)
- `0009_pageblockgalleryimagetranslation_link_label_and_more` — per-image
  link fields
- `0010_alter_pageblockgalleryimagetranslation_link_url_and_more` — scheme
  validator on `link_url`, `unique_cover_per_block` partial constraint,
  composite index `(block, -is_cover, order)`
- `0011_alter_pageblock_image_and_more` — hashed UUID `upload_to`
  callables for `PageBlock.image` and `PageBlockGalleryImage.image`
- `0012_alter_pageblockgalleryimage_external_url` — `URLValidator(schemes=
  ["http", "https"])` on `external_url`
- `products.0004` / `services.0007` / `tenants.0007` — hashed `upload_to`
  applied to `ProductImage.image`, `Service.hero_image`, `TenantProfile.logo`

### Additional hardening landed via adversarial fixes
- `_validate_safe_link` for `link_url`: rejects `javascript:`, `data:`,
  `vbscript:`, `file:`, protocol-relative (`//host`), WHATWG backslash
  equivalent (`/\host`), and embedded ASCII `\t`/`\r`/`\n` (WHATWG
  strip vectors)
- Scheme allowlist applied at three layers: model validator + serializer
  validator + FE `sanitizeLinkUrl`
- `CappedImageField` (in `backend/api/fields.py`) — 10 MB hard cap +
  multi-file reject, runs BEFORE Pillow opens the spooled upload. Used on
  PageBlock.image, PageBlockGalleryImage.image, ProductImage.image,
  Service.hero_image
- `unique_cover_per_block` partial UniqueConstraint + `select_for_update`
  demote + IntegrityError → 400 (constraint-name match only)
- `reorder` action: UUID validation, INT4 clamp, Infinity / NaN filter,
  top-level list body support
- Cross-workspace authz: `_enforce_editor_on_object(request, view, obj)`
  helper applied to every `@action(permission_classes=[IsTenantEditor])`
  that needs it (reorder, clear_image, translate × 6 viewsets) — closes
  the `TenantPermissionMixin.get_permissions` eclipsing bug
- `clear_image` block action (POST) — clears the canonical `PageBlock.image`
  without deleting the storage file (consistent with gallery DELETE)
- Soft-delete of `PageBlock` cascades to translations + gallery rows;
  gallery viewsets gate detail / update / destroy / reorder against
  `block.deleted_at`
- Audit: gallery viewsets log every mutation; `diff_changed_fields`
  normalizes FK fields (pk vs pk) and filters `auto_now`
- Pillow `MAX_IMAGE_PIXELS = 24M` (set in `PagesConfig.ready()` to avoid
  ordering issues with settings import)
- `DATA_UPLOAD_MAX_MEMORY_SIZE` / `FILE_UPLOAD_MAX_MEMORY_SIZE` /
  `DATA_UPLOAD_MAX_NUMBER_FILES` capped in settings

### Frontend hardening
- `useDraftField` hook (`frontend/src/hooks/useDraftField.ts`) — focus-
  guarded draft state, commit-on-blur, commit-on-unmount; used by gallery
  alt/caption and LinkPicker URL/label inputs
- `sanitizeLinkUrl` in `GalleryBlock.tsx` mirrors the BE allowlist
- `FilePickerButton` (`frontend/src/components/ui/file-picker-button.tsx`)
  — i18n-friendly file picker, resets `input.value` before opening so the
  same file can be re-picked
- `BlockImageSection` — extracted from `BlockEditDialog`; `Delete image`
  button with in-flight guard
- `GalleryImagesEditor` — row-per-image editor with file/URL drafts,
  `crypto.randomUUID()` draft ids, blob URL cleanup on unmount, optimistic
  state with rollback, useCallback handlers + memoized `useLinkDestinations`
  so `GalleryImageRow` memo holds for untouched rows
- `BlockEditDialog.currentBlock` local state — prevents stale closure
  reverting block-level updates when editing the gallery
- `readApiError` shared helper (`frontend/src/lib/api.ts`) — surfaces DRF
  validation messages (both bare-string `detail` and field-list shapes)
- Dev-only `/media` proxy in `vite.config.ts` + `static()` route in
  `config/urls.py` (DEBUG-only) — fixes the pre-existing `<img>` 404 for
  hero/image blocks in dev
- React 19 native `<title>` / `<meta>` / `<link>` rendering in
  `PublicServiceDetailPage` (replaced imperative `document.createElement`)
- `getCookie` helper extracted to `lib/cookies.ts`

## Summary

Add proper image upload support for the `gallery` block type. Introduce a new `PageBlockGalleryImage` model (FK to `PageBlock`, one row per image) plus a sibling per-locale `PageBlockGalleryImageTranslation` table for alt/caption text — following Option B (canonical + translations) used everywhere else. Expose nested REST endpoints under PageBlock (multipart upload, CRUD, bulk reorder). Migrate existing URL lists in `PageBlockTranslation.content.images`. Replace the textarea in `BlockEditDialog` with a row-per-image UI (file input + Upload button per row, a "+" to add another).

### Pre-existing bug fixed along the way

`/media/*` is not reachable in dev (Django's `urls.py` doesn't expose `MEDIA_URL`, and Vite's proxy only covers `/api`). Result: when editing a `hero` or `image` block, `target.block.image = "/media/..."` arrives correctly in the API payload but the `<img>` preview 404s. Gallery uploads would hit the same wall. Fix in this PR.

## Decisions

The ticket flagged three decision points. Defaults below; the user can override before I implement.

1. **alt/caption — per-locale vs canonical.** **Recommended: per-locale.** Adds a `PageBlockGalleryImageTranslation` table (`{gallery_image, locale, alt, caption}`); matches Option B used by every other content model in the schema. The cost (one extra 4-column table) is much smaller than the inconsistency cost of breaking the convention. Public render falls back to `workspace.default_locale` when the requested locale has no row, same as other block translations.
2. **Legacy URL list.** **Recommended: migrate then drop reads.** Data migration converts each entry in `PageBlockTranslation.content.images`: MEDIA-hosted URLs become `PageBlockGalleryImage` rows pointing at the existing file; external URLs become rows with `external_url` set (no `image` upload). Public renderer reads ONLY from the new model. Legacy `content.images` is no longer read but the data migration is idempotent and logs every action, so a rollback is possible. We keep the field in `content` JSON untouched for now; a future cleanup ticket can strip it.
3. **`is_cover` invariant.** **Recommended: single-cover.** Setting `is_cover=true` on one row demotes any prior cover on the same block to `false`, inside a single transaction. List ordering: cover first, then `order`. If no row has `is_cover=true`, the first by `order` is the implicit cover (the public payload exposes both fields verbatim — frontend decides).
4. **Delete cleanup.** **Recommended: DB row only.** Match `ProductImage`'s existing behavior — deleting the row removes the DB record; the file in storage stays. (Existing media-cleanup is a separate concern handled by a future janitor cron, same as elsewhere. **Superseded by ticket 86ca8a8rk**: files are now deleted on commit via core/files.py signals, with the purge_orphan_media janitor as backstop.) Avoids accidental deletion of files still referenced by snapshots / backups.
5. **Soft-delete.** **Recommended: no SoftDeleteMixin on the gallery image model.** Matches `ProductImage`. Cascade on PageBlock hard-delete (`on_delete=CASCADE`). When the parent PageBlock is soft-deleted, the gallery rows are not surfaced (the nested listing only matches non-deleted blocks via `objects` manager); on restore they reappear; on `purge_deleted` of the block they are removed by cascade.

## Steps

### Backend

1. **Model + migration (`backend/pages/models.py` + new migration).**
   - Add `PageBlockGalleryImage(TimeStampedMixin)`:
     - `id` UUID PK, `block` FK to `PageBlock` (CASCADE, `related_name="gallery_images"`),
     - `image` `ImageField(upload_to="pages/blocks/gallery/", blank=True)`,
     - `external_url` `URLField(blank=True)` (mutually exclusive with `image` at the validation layer; one of them must be present),
     - `order` `PositiveIntegerField(default=0)`,
     - `is_cover` `BooleanField(default=False)`,
     - `Meta: ordering = ["-is_cover", "order"]`.
   - Add `PageBlockGalleryImageTranslation(TimeStampedMixin)`:
     - `id` UUID PK, `gallery_image` FK (CASCADE, `related_name="translations"`),
     - `locale` CharField(10), `alt` CharField(255, blank), `caption` TextField(blank),
     - `Meta: unique_together = [["gallery_image", "locale"]], ordering = ["locale"]`.
   - Generate migration via `makemigrations`.

2. **Serializers (`backend/api/serializers.py`).**
   - `PageBlockGalleryImageTranslationSerializer` — fields: `id, locale, alt, caption, created_at, updated_at`.
   - `PageBlockGalleryImageSerializer` — fields: `id, image, external_url, order, is_cover, translations, created_at, updated_at`; `translations` read-only nested; `validate()` enforces exactly one of `image` / `external_url` is set.
   - `PageBlockSerializer.gallery_images = PageBlockGalleryImageSerializer(many=True, read_only=True)` — include in `fields`.

3. **Viewsets (`backend/api/viewsets.py`).**
   - `PageBlockGalleryImageViewSet` — nested under `pages/<page_pk>/blocks/<block_pk>/gallery-images/`. Pagination off. Permissions via `TenantPermissionMixin`. `_get_block()` validates parent block, asserts `block.block_type == "gallery"` (else 400 with `{"detail": "Gallery images are only allowed on gallery blocks."}`), runs `check_object_permissions` against the page.
     - `perform_create`: assign block, then if `is_cover=true` demote sibling covers in a transaction.
     - `perform_update`: if `is_cover` flipped to true, demote siblings.
     - `perform_destroy`: log audit, delete row only.
     - `@action(detail=False, methods=["post"], url_path="reorder")` — accepts `[{id, order}]`, validates all ids belong to the block, applies updates atomically.
   - `PageBlockGalleryImageTranslationViewSet` — nested under `.../gallery-images/<gallery_image_pk>/translations/`, lookup by locale. Permissions via `TenantPermissionMixin`. Validates parent gallery image's block belongs to the active workspace.

4. **URL routing (`backend/api/urls.py`).**
   - Register `gallery-images` on the existing `pages_blocks_nested` router.
   - Add a deeper nested router for translations under each gallery image.

5. **Public renderer (`backend/api/views_public.py`).**
   - Extend `_build_blocks_payload`: when `block.block_type == "gallery"`, set `content["images"]` to a list materialized from `block.gallery_images.all()` (already ordered by Meta). Each entry: `{url, external_url, alt, caption, is_cover, order}`. `url` resolves `image.url` if present, else empty. alt/caption look up the gallery-image translation for `locale`, then fall back to `default_locale`, then empty. The legacy `content.images` JSON is overwritten.

6. **Data migration (`pages/migrations/0007_…`).**
   - Iterate every `PageBlock` with `block_type="gallery"` that has zero `PageBlockGalleryImage` rows.
   - For each `PageBlockTranslation` of that block, read `content.get("images", [])`:
     - String entries → treat as URL. Object entries → read `url`, `alt`, `caption`.
     - If URL starts with `settings.MEDIA_URL`, resolve to a path under `MEDIA_ROOT`; if file exists, create `PageBlockGalleryImage(image=<path>, order=idx, is_cover=(idx==0))`.
     - Else, create `PageBlockGalleryImage(external_url=<url>, order=idx, is_cover=(idx==0))`.
     - Translate alt/caption into `PageBlockGalleryImageTranslation` rows for the same locale.
   - De-duplicate rows across locales by URL (canonical row gets translations for each locale that referenced it).
   - Idempotent — bails on blocks that already have gallery_images. Uses `print` to log each touched block + count (visible in `migrate` output).
   - Wrapped in `core.translation_signals.disable_stale_signal()` so the stale-flag pre-save snapshots stay quiet during the bulk write.

### Pre-existing bug — `/media` not reachable in dev

7a. **`backend/config/urls.py`.** When `settings.DEBUG`, append `static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)` to `urlpatterns` so Django's dev server serves uploaded files at `/media/*`. (Production deployments would still front this through nginx or similar — DEBUG-only gate keeps prod behavior unchanged.)

7b. **`frontend/vite.config.ts`.** Add a `/media` proxy entry pointing at `http://backend:8000` (same pattern as `/api`). This fixes broken previews for the existing `hero`/`image` blocks and for the new gallery thumbnails.

### Frontend

7. **API client (`frontend/src/lib/pages.ts`).**
   - Types: `PageBlockGalleryImageTranslation`, `PageBlockGalleryImage`, writable variants.
   - Extend `PageBlock` with `gallery_images: PageBlockGalleryImage[]`.
   - New helpers:
     - `listGalleryImages(pageId, blockId)`,
     - `createGalleryImage(pageId, blockId, { file?, external_url?, order?, is_cover? })` — multipart when `file` present, JSON otherwise,
     - `updateGalleryImage(pageId, blockId, imageId, patch)`,
     - `deleteGalleryImage(pageId, blockId, imageId)`,
     - `reorderGalleryImages(pageId, blockId, items: {id, order}[])`,
     - `upsertGalleryImageTranslation(pageId, blockId, imageId, locale, { alt, caption })` (PATCH on existing, POST otherwise — same shape as block translations).

8. **`BlockEditDialog.tsx` — gallery branch (row-per-image UX).**
   - Replace the textarea. New panel = list of image rows + a "+" button.
   - **Each row** (for an image already saved):
     - Small thumbnail preview (img on `url || external_url`).
     - Alt input (locale-scoped) + caption input — inline, save on blur.
     - "Is cover" star toggle.
     - Up / down arrows for reorder (matches the items pattern already in this file).
     - Delete button.
   - **Each row** (for a not-yet-uploaded slot):
     - File input (`<input type="file" accept="image/*">`).
     - "Upload" button — disabled until a file is picked. On click → `createGalleryImage(pageId, blockId, { file })`. On success the row swaps to the "saved" state above.
     - Cancel button to remove the empty slot.
   - **"+ Add image" button** at the bottom of the list — appends a new empty slot row.
   - All actions are optimistic where it makes sense (alt/caption, is_cover, reorder, delete); upload waits for the server then mutates the in-dialog state.
   - The dialog's Save button becomes "Done" for gallery — gallery mutations are their own HTTP calls, the dialog just closes.
   - Keep the existing cta_url/cta_label fields (gallery blocks still support a CTA at the block level).

9. **i18n keys.**
   - Add labels to `frontend/src/i18n/locales/en/*.json` and `es/*.json` for: `gallery.addImage`, `gallery.addExternalUrl`, `gallery.setAsCover`, `gallery.cover`, `gallery.emptyState`, `gallery.removeImage`, `gallery.uploadError`, `gallery.altLabel`, `gallery.captionLabel`.

### Tests

10. **`backend/api/tests/test_pages_api.py` — new `PageBlockGalleryImageTest` class.**
    - POST upload with `SimpleUploadedFile`: 201, file path starts with `pages/blocks/gallery/`.
    - POST upload to a `text` block: 400 with explanatory error.
    - PATCH `is_cover=true` on image B when A was cover: A.is_cover becomes false.
    - Reorder endpoint: POST `[{id, order}]` updates rows; ids from other blocks rejected with 400.
    - DELETE: row removed, file remains untouched (no assertion on storage cleanup since we documented "row only").
    - GET nested list as viewer: 200; as anon: 403.
    - Translation: POST gallery-image translation, PATCH same locale updates, list returns it.
    - Public response: GET `/api/public/<tenant>/<workspace>/<locale>/pages/<slug>/` for a page with a gallery block renders `content.images` from the new model and respects per-locale alt/caption with fallback.

### Architecture doc

11. **`docs/ARCHITECTURE.md`.**
    - Add a Decision row: "Gallery block uses dedicated `PageBlockGalleryImage` model + per-locale `PageBlockGalleryImageTranslation` (Option B). Single-cover invariant enforced on write. Legacy `content.images` URL list is replaced by the materialized payload at public-render time."

### API docs

12. **`backend/pages/llm-api.md`.** Regenerate (or create) — document the new nested endpoints under PageBlock.

## Files to create / modify

### Created
- `backend/pages/migrations/0007_pageblockgalleryimage.py` (model)
- `backend/pages/migrations/0008_migrate_gallery_urls.py` (data migration)
- Maybe `backend/pages/llm-api.md` if not present

### Modified
- `backend/pages/models.py` — `PageBlockGalleryImage`, `PageBlockGalleryImageTranslation`
- `backend/api/serializers.py` — two new serializers, extend `PageBlockSerializer`
- `backend/api/viewsets.py` — two new viewsets
- `backend/api/urls.py` — new nested routers
- `backend/api/views_public.py` — `_build_blocks_payload` materializes gallery
- `backend/api/tests/test_pages_api.py` — new test class
- `backend/config/urls.py` — serve `MEDIA_URL` in DEBUG (fixes `/media` preview bug)
- `frontend/vite.config.ts` — proxy `/media` to backend (fixes `/media` preview bug)
- `frontend/src/lib/pages.ts` — types + helpers
- `frontend/src/pages/pages/components/BlockEditDialog.tsx` — replace textarea with row-per-image gallery panel
- `frontend/src/i18n/locales/{en,es}/...` — strings
- `docs/ARCHITECTURE.md` — new Decision row

## Dependencies

None. No new packages on either side.

## Risks / Considerations

- **Migration robustness.** The legacy data lives in JSON, not the schema — types vary (string vs object). The migration must tolerate both shapes and missing fields. Documented as `print`-logging idempotent.
- **External URLs.** Some tenants may have entries that point at CDNs we don't control. The `external_url` field preserves them; we do not download them server-side.
- **Cover semantics in multi-translation reads.** Cover is a canonical property, not translatable — same image is the cover in every locale. Documented above.
- **Audit log.** The gallery image is a child of PageBlock, similar to translations. Following the existing audit convention (translations are not individually logged — only the parent block is), gallery image mutations also will NOT emit audit entries. If we later need them, add explicit `log_action` calls in the viewset.
- **Tests.** No frontend tests in the existing repo for `BlockEditDialog`; backend coverage is the line of defense.
