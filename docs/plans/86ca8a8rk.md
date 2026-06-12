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
   - `pre_save` (existing rows only) → compares stored vs incoming file name;
     when it changed (replacement or clear), schedules the OLD file's
     deletion `on_commit`. Covers image replacement, `clear_image`, and
     logo replace/clear.
   - Deletion callbacks are best-effort (`try/except` + log warning): a
     post-commit storage failure must never break the response; the janitor
     sweeps anything that slips through.
   - Safe to delete eagerly in this codebase because every upload gets a
     unique UUID name (`hashed_*_upload`) — two rows never share a file.
2. **Janitor management command** (`purge_orphan_media`) — weekly cron that
   scans the five known upload prefixes inside `MEDIA_ROOT` and deletes files
   not referenced by ANY row (live or soft-deleted — trashed rows still own
   their files). Flags: `--dry-run` and `--min-age-hours` (default 24) using
   file mtime, so an upload whose transaction hasn't committed yet is never
   swept. Mirrors the `purge_deleted` command's UX. Also clears the
   historical backlog accumulated until now.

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

1. **`core/files.py`** — `register_file_cleanup(model_label, *field_names)`
   factory wiring `post_delete` + `pre_save` receivers with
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
   `purge_deleted` recommendation. No API endpoints change → no `llm-api.md`
   updates.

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
- **`pre_save` cost:** one extra `SELECT` per save of the five models to read
  the stored file name (skipped for inserts via `pk` presence check +
  `update_fields` awareness). Negligible at current scale.
- **Janitor race with in-flight uploads:** a file lands on disk BEFORE its
  row commits — `--min-age-hours` (mtime-based, default 24) makes the sweep
  safe; never run with `0` in production.
- **Janitor scope:** only the five known prefixes are scanned — anything else
  under `MEDIA_ROOT` is never touched.
- **`FileSystemStorage.delete`** ignores missing files (idempotent) and the
  callbacks swallow + log storage errors — deletion is best-effort by design,
  with the janitor as the completeness guarantee.
- Production storage today is the local filesystem; if S3/GCS lands later,
  the same storage-API calls work but the janitor's listing must move from
  `os.walk` to `storage.listdir` (noted in the command's docstring).
