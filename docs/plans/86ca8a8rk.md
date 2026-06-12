# Plan: Media file cleanup — delete files on hard-delete + orphan janitor cron

**Task ID:** 86ca8a8rk
**Branch:** 86ca8a8rk/media-file-cleanup
**Status:** IMPLEMENTED

## Summary

Today no flow ever deletes files from `MEDIA_ROOT`: hard-deleting a row
(gallery image, product image, cascading `permanent` deletes,
`purge_deleted`), clearing a field (`clear_image`) and replacing an image all
leave the file orphaned forever. The "future janitor cron" promised in code
comments (`api/viewsets.py` clear_image, plan 86c9h1ymp §4) never existed.

Two layers (design + behavior matrix approved in ticket 86ca8a8rk):

1. **Immediate, transaction-safe deletion via signals** — a reusable helper
   in `core/files.py` registers, per (model, field):
   - `post_delete` → `transaction.on_commit(storage.delete)`: the file dies
     only when the row's deletion COMMITS. Rollback → file untouched (a live
     row can never point to a dead file). Covers cascades: `permanent` of a
     page/service/product/workspace fires `post_delete` per child row, and
     `purge_deleted` does too (registering receivers disables Django's
     fast-delete path for these models, so signals always fire).
   - replacement/clear detection split across `pre_save` (compares stored vs
     incoming name, stashes the old one on the instance — clearing any stale
     stash first) and `post_save` (schedules the OLD file's deletion).
     Scheduling from `post_save` is what keeps autocommit safe: with no
     ATOMIC_REQUESTS, `on_commit` runs callbacks immediately, so a pre_save
     schedule would unlink the old file before the UPDATE even executes.
     Covers image replacement, `clear_image`, and logo replace/clear.
     *(Adjusted during the adversarial review — the original pre_save-only
     design was the review's Critical finding.)*
   - Deletion callbacks are best-effort (`try/except` + log warning): a
     post-commit storage failure must never break the response; the janitor
     sweeps anything that slips through.
   - Safe to delete eagerly in this codebase because every upload gets a
     unique UUID name (`hashed_*_upload`) — two rows never share a file.
2. **Janitor management command** (`purge_orphan_media`) — weekly cron that
   scans the five known upload prefixes inside `MEDIA_ROOT` and deletes files
   not referenced by ANY row (live or soft-deleted — trashed rows still own
   their files). Flags: `--dry-run`, `--min-age-hours` (default 24, file
   mtime, so an upload whose transaction hasn't committed yet is never
   swept; `0` is refused unless `--force` is also passed) and `--force`.
   Negative min-age raises `CommandError`; per-file OS errors are counted
   and reported without aborting the sweep. Mirrors the `purge_deleted`
   command's UX. Also clears the historical backlog accumulated until now.

Registered (model, field) pairs and their storage prefixes:

| Model.field | Prefix |
|---|---|
| `pages.PageBlock.image` | `pages/blocks/` |
| `pages.PageBlockGalleryImage.image` | `pages/blocks/gallery/` |
| `products.ProductImage.image` | `products/images/` |
| `services.Service.hero_image` | `services/` |
| `tenants.TenantProfile.logo` | `tenants/logos/` |

Behavior matrix (the spec — from the ticket):
- **Deleted (on commit):** row hard-delete (gallery/product image), cascading
  `permanent` deletes (page/service/product/workspace), `purge_deleted`,
  image replacement (the old file), `clear_image`, logo replace/clear.
- **Never deleted:** soft-delete (restorable), restore, trashed block's
  gallery images (reappear on restore), archiving, translation deletes
  (text, not files), transaction rollback.
- **Janitor sweeps:** pre-existing backlog, post-commit delete failures,
  crashes between commit and callback.

## Steps

1. **`core/files.py`** — receiver factory wiring `post_delete` +
   `pre_save`/`post_save` (detect → stash → schedule) with
   `transaction.on_commit` deletion; `MEDIA_CLEANUP_REGISTRY` constant
   holding the five (model, field) pairs; receivers resolve models via
   `django.apps.get_model` at `ready()` time (no circular imports).
2. **`core/apps.py`** — extend `CoreConfig.ready()` to call the registration
   (idempotent, `dispatch_uid` per model+field).
3. **`core/management/commands/purge_orphan_media.py`** — scan the five
   prefixes, build the referenced-names set from `all_objects` (or `objects`
   where no soft delete exists) `values_list`, delete unreferenced files
   older than `--min-age-hours` (default 24); `--dry-run` prints instead.
4. **Tests** (`core/tests/test_media_cleanup.py`), using
   `TestCase.captureOnCommitCallbacks`:
   - row delete → file deleted after commit; transaction ROLLBACK → file kept
     (the critical test);
   - replacement → old file deleted, new kept; field clear → file deleted;
   - soft-delete + restore → file kept throughout;
   - cascading hard delete (page permanent with gallery images) → all files
     deleted; `purge_deleted` purge → files deleted;
   - storage failure in callback → logged, no exception;
   - janitor: orphan removed, file referenced by a SOFT-DELETED row kept,
     `--min-age-hours` respected, `--dry-run` writes nothing.
5. **Docs** — ARCHITECTURE.md decision row; note the weekly cron next to the
   `purge_deleted` recommendation. Endpoint SHAPES don't change, but the
   documented storage semantics do — `llm-api.md` lines claiming "file in
   storage is not auto-deleted" (and sibling DELETE/permanent docs) get
   corrected, plus the stale `clear_image` comment and the test pinning the
   old behavior.

## Files to create/modify

- `backend/core/files.py` — NEW: cleanup signal factory + registry
- `backend/core/apps.py` — register cleanup in `ready()`
- `backend/core/management/commands/purge_orphan_media.py` — NEW: janitor
- `backend/core/tests/test_media_cleanup.py` — NEW: test suite
- `docs/ARCHITECTURE.md` — decision row (media lifecycle)
- `docs/plans/86ca8a8rk.md` — this plan

## Dependencies

None — Django built-ins only (`post_delete`, `pre_save`,
`transaction.on_commit`, storage API).

## Risks / Considerations

- **`TestCase` transactions:** `on_commit` callbacks never run inside
  Django's test transactions — every signal test must use
  `captureOnCommitCallbacks(execute=True)`; the rollback test asserts the
  callback list stays empty.
- **`pre_save` cost:** one extra `SELECT` per UPDATE of the five models to
  read the stored file name (inserts skipped via `_state.adding` — the UUID
  default PKs are never None — and `update_fields`-narrowed saves that don't
  touch the file fields skip entirely). Negligible at current scale.
- **Janitor race with in-flight uploads:** a file lands on disk BEFORE its
  row commits — `--min-age-hours` (mtime-based, default 24) makes the sweep
  safe; `0` is refused unless `--force` is also passed (never in production).
- **Janitor scope:** only the five known prefixes are scanned — anything else
  under `MEDIA_ROOT` is never touched.
- **`FileSystemStorage.delete`** ignores missing files (idempotent) and the
  callbacks swallow + log storage errors — deletion is best-effort by design,
  with the janitor as the completeness guarantee.
- Production storage today is the local filesystem; if S3/GCS lands later,
  the same storage-API calls work but the janitor's listing must move from
  `os.walk` to `storage.listdir` (noted in the command's docstring).
