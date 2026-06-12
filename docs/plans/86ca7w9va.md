# Plan: Unify and define hard vs soft delete for content translations

**Task ID:** 86ca7w9va
**Branch:** 86ca7w9va/unify-translation-delete
**Status:** IMPLEMENTED

## Summary

Translation deletion is inconsistent across content types: the same generic
`NestedTranslationViewSet.perform_destroy` soft-deletes Page/Service
translations and hard-deletes Product/Blog/Category translations depending on
a `hasattr(instance, "soft_delete")` check; `PageBlockTranslationViewSet`
hard-deletes a model that *is* soft-delete-capable; no frontend UI exists to
delete or restore a translation at all; and the `unique_together` constraints
on soft-delete translation models are unconditional, so delete→recreate of the
same locale/slug raises IntegrityError 500 (latent — never fires today only
because there is no delete UI).

Decisions taken with the user (consistency over effort):

| Case | Today | Decision |
|---|---|---|
| Page / Service (+ translations) | soft, incomplete | **SOFT — complete** (trash listing + delete/restore UI) |
| PageBlock + PageBlockTranslation | mixed (viewset outlier hard-deletes) | **SOFT — fix outlier**, blocks recoverable from a per-editor trash |
| Product (+ ProductTranslation) | hard | **SOFT** (mirror Service; backend now, UI when products FE lands) |
| Post / Blog (+ PostTranslation) | hard | **SOFT** (mirror Page; backend now, UI when blog FE lands) |
| Categories (Service/Product/Blog + translations) | hard, orphans children silently | **HARD + "in use" guard** (409 when live children exist) |
| Gallery image (asset) | hard, no confirmation | **HARD + confirmation dialog** |
| Gallery image translation (alt/caption) | hard | **HARD** (unchanged) |

Cross-cutting (mandatory for soundness):

1. **Conditional unique constraints** — every soft-delete translation model
   converts `unique_together` to `UniqueConstraint(...,
   condition=Q(deleted_at__isnull=True))` so a soft-deleted row never blocks
   recreation. Slug is *released* on soft-delete. Pattern reference:
   `team.Invite` partial constraint.
2. **Explicit delete strategy** — `NestedTranslationViewSet` subclasses declare
   `delete_strategy = "soft" | "hard"`; no more `hasattr` polymorphism. Soft
   viewsets also gain a `GET .../translations/trash/` listing.
3. **Restore with slug-conflict detection + override** — restoring an entity
   (or a single translation) whose slug was reused by a live row returns
   `409 {code: "slug_conflict", conflicts: [{locale, slug, held_by}]}`. The
   client may retry with `override: true`, which auto-suffixes (`home` →
   `home-2`) the *restored* item's conflicting slugs — the live item's URL is
   never touched. Single-translation restore where a live row exists for the
   same `(parent, locale)` is a `409 {code: "locale_conflict"}` with no
   override (a locale cannot be suffixed).
4. **default_locale guard** stays as is (uniform, correct).

## Steps

1. **Models — soften Product & Post** (`products/models.py`, `blog/models.py`):
   add `SoftDeleteMixin` + `SoftDeleteManager`/`AllObjectsManager` to
   `Product`, `ProductTranslation`, `Post`, `PostTranslation`; cascade
   `soft_delete()` / `restore()` on the canonicals (mirror `Service`).
2. **Conditional constraints** on all five soft translation models
   (`PageTranslation`, `PageBlockTranslation`, `ServiceTranslation`,
   `ProductTranslation`, `PostTranslation`): replace `unique_together` with
   named conditional `UniqueConstraint`s.
3. **Migrations** for pages, services, products, blog.
4. **Viewsets** (`api/viewsets.py`):
   - `NestedTranslationViewSet`: explicit `delete_strategy`, `trash` action,
     restore conflict detection (`locale_conflict` / `slug_conflict` +
     `override`).
   - Subclasses: content translations → `soft`; category translations →
     `hard`.
   - `PageBlockTranslationViewSet.perform_destroy` → `soft_delete()` (fix
     outlier).
   - `PageBlockViewSet`: add `trash` + `restore` actions (per-page block
     trash).
   - `ProductViewSet` / `PostViewSet`: soft destroy + `trash` / `restore` /
     `permanent` actions (mirror `ServiceViewSet`); restore uses the shared
     slug-conflict helper.
   - `Page` / `Service` restore: adopt the same conflict + override semantics.
   - Category viewsets (`CategoryViewSet`, `ServiceCategoryViewSet`,
     `PostCategoryViewSet`): `perform_destroy` guard → 409
     `{code: "category_in_use", details}` when live children exist.
5. **Shared helper** (`api/lifecycle.py`): `translation_slug_conflicts(...)` +
   `suffix_conflicting_slugs(...)` used by every restore path.
6. **purge_deleted** management command: extend to purge soft-deleted
   Products/Posts (+ their translations).
7. **Backend tests**: delete→recreate per content type; block-translation soft
   destroy; Product/Post lifecycle (trash/restore/permanent); restore
   conflicts (409, override suffix, live row untouched); locale_conflict on
   single-translation restore; category in-use guard; default_locale guard
   regression; `locales_with_content` frees a locale once its translations are
   soft-deleted.
8. **Frontend lib**: `deletePageTranslation`, `restorePageTranslation`,
   `listPageTranslationsTrash`, `listBlocksTrash`, `restoreBlock` (pages.ts);
   `deleteServiceTranslation`, `restoreServiceTranslation`,
   `listServiceTranslationsTrash` (services.ts).
9. **Frontend UI**:
   - Page editor: delete-translation button (confirmation; hidden for default
     locale + non-admins) + "deleted translations" restore section; deleted
     blocks restore section; 409 conflict dialog with "Restore anyway"
     (override).
   - Service editor: same translation delete + restore section.
   - Gallery image delete: confirmation dialog.
   - Service categories page: surface the new 409 `category_in_use` toast.
10. **i18n** keys (en/es) for all new UI.
11. **Docs**: ARCHITECTURE.md lifecycle row update; `llm-api.md` regeneration
    for affected apps.

## Files to create/modify

- `backend/products/models.py` — soften Product/ProductTranslation + cascades + conditional constraints
- `backend/blog/models.py` — soften Post/PostTranslation + cascades + conditional constraints
- `backend/pages/models.py` — conditional constraints (PageTranslation, PageBlockTranslation)
- `backend/services/models.py` — conditional constraints (ServiceTranslation)
- `backend/{pages,services,products,blog}/migrations/` — new migrations
- `backend/api/viewsets.py` — delete_strategy, trash actions, restore conflicts/override, block trash/restore, Product/Post lifecycle, category guards
- `backend/api/lifecycle.py` — slug-conflict helpers
- `backend/core/management/commands/purge_deleted.py` (location TBC) — products/posts purge
- `backend/api/tests/test_translation_lifecycle.py` — new test module
- `frontend/src/lib/pages.ts`, `frontend/src/lib/services.ts` — new API functions
- `frontend/src/pages/pages/PageEditorPage.tsx` (+ components) — translation delete/restore UI
- `frontend/src/pages/pages/components/BlocksSection.tsx` — deleted blocks restore
- `frontend/src/pages/pages/components/GalleryImageRow.tsx` (+ editor) — delete confirmation
- `frontend/src/pages/services/ServiceEditorPage.tsx` — translation delete/restore UI
- `frontend/src/pages/services/ServiceCategoriesPage.tsx` — 409 handling
- `frontend/src/i18n/locales/{en,es}.json` — new keys
- `docs/ARCHITECTURE.md`, `backend/*/llm-api.md`, `docs/llm-apis.md` — docs

## Dependencies

None — no new packages.

## Risks / Considerations

- **Removing `unique_together` drops DRF's auto `UniqueTogetherValidator`** on
  translation serializers. The app-level pre-checks in `perform_create`
  already produce friendly 400s using live-rows-only queries (now matching DB
  semantics); update paths must be checked for slug-collision handling.
- **Restore ordering**: conflicting slugs must be re-suffixed *while the row
  is still soft-deleted* (conditional constraint ignores deleted rows), then
  `deleted_at` flipped — otherwise the constraint fires mid-restore.
- **Category guard is a behavior change** for the existing service-categories
  UI (deletion used to orphan silently) — frontend toast added in the same PR.
- **Suffix loop must terminate**: cap attempts and fall back to a UUID suffix.
- Products/Blog have no frontend yet — their delete/restore UI intentionally
  ships later with their FE; the backend model change lands now for coherence.
