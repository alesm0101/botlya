"""Transaction-safe media file cleanup (ticket 86ca8a8rk).

A file in MEDIA_ROOT lives exactly as long as some DB row references it:
it dies with its last reference (hard delete, replacement, or field clear),
never before. Two mechanisms enforce this:

- `post_delete` receivers schedule the file's deletion via
  `transaction.on_commit` — the file is removed only once the row's deletion
  COMMITS. A rollback leaves the file untouched, so a live row can never
  point to a dead file. Cascading hard deletes (page/service/product/
  workspace `permanent`, `purge_deleted`) fire `post_delete` per child row;
  registering these receivers also disables Django's fast-delete path for
  the models, guaranteeing the signals always run.
- replacement/clear detection is split across `pre_save` (reads the stored
  name and stashes it on the instance) and `post_save` (schedules the OLD
  file's deletion). Scheduling from `post_save` — never `pre_save` — is what
  keeps autocommit safe: this project has no ATOMIC_REQUESTS, and in
  autocommit `transaction.on_commit` runs callbacks IMMEDIATELY, so a
  pre_save schedule would unlink the old file before the UPDATE even
  executes (a failing UPDATE would then leave a live row pointing at a dead
  file). From post_save the UPDATE has already succeeded — and inside an
  atomic block the deletion still defers to the commit.

Deleting eagerly is safe in this codebase because every upload gets a unique
UUID name (`hashed_*_upload` callables) — two rows never share a file.

Callbacks are best-effort by design: a storage failure after commit is
logged, never raised. The `purge_orphan_media` janitor command sweeps
anything left behind (plus the historical backlog from before this landed).

Known paths the signals do NOT cover — all degrade to an orphaned file that
the janitor sweeps, never to a deleted live file:
- `QuerySet.update()` / `bulk_update()` on a file field bypass pre/post_save
  entirely (no code in the repo does this today).
- A re-entrant save fired from another post_save receiver of the same model
  evicts the in-flight stash (the unconditional clear re-runs against the
  already-updated row), so the replaced file is leaked instead of deleted.

Soft deletes never touch files: `soft_delete()` saves with
`update_fields=["deleted_at"]`, which the `pre_save` receiver skips, and no
row is deleted so `post_delete` never fires.
"""
import logging

from django.apps import apps
from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_save

logger = logging.getLogger(__name__)

# Instance attribute carrying {field_name: old_file_name} between the
# pre_save detection and the post_save scheduling of the same save() call.
_PENDING_ATTR = "_media_cleanup_pending_old"

# (app_label.ModelName -> file field names). Storage prefixes for reference:
#   pages.PageBlock.image              -> pages/blocks/
#   pages.PageBlockGalleryImage.image  -> pages/blocks/gallery/
#   products.ProductImage.image        -> products/images/
#   services.Service.hero_image        -> services/
#   tenants.TenantProfile.logo         -> tenants/logos/
MEDIA_CLEANUP_REGISTRY = {
    "pages.PageBlock": ("image",),
    "pages.PageBlockGalleryImage": ("image",),
    "products.ProductImage": ("image",),
    "services.Service": ("hero_image",),
    "tenants.TenantProfile": ("logo",),
}


def _schedule_storage_delete(storage, name):
    """Delete `name` from `storage` once the current transaction commits.

    Best-effort: storage errors are logged, never raised — the janitor
    (`purge_orphan_media`) sweeps anything that slips through.
    """
    if not name:
        return

    def _delete():
        try:
            storage.delete(name)
        except Exception:  # noqa: BLE001 — best-effort by design
            logger.warning(
                "media-cleanup: could not delete %r — the purge_orphan_media "
                "janitor will sweep it", name, exc_info=True,
            )

    transaction.on_commit(_delete)


def _make_post_delete_receiver(field_names):
    def receiver(sender, instance, **kwargs):
        for field_name in field_names:
            field_file = getattr(instance, field_name, None)
            if field_file and field_file.name:
                _schedule_storage_delete(field_file.storage, field_file.name)
    return receiver


def _make_pre_save_receiver(field_names):
    """DETECT a replacement/clear and stash the old name — scheduling happens
    in post_save, after the UPDATE succeeded (see module docstring)."""
    def receiver(sender, instance, **kwargs):
        # ALWAYS clear first, before any early return: a stash left by a
        # FAILED earlier save (post_save never fired) must not survive into
        # a later, unrelated save — post_save would consume it and delete
        # the file the live row still references.
        instance.__dict__.pop(_PENDING_ATTR, None)
        if kwargs.get("raw"):
            return  # loaddata fixtures must never touch real files
        # _state.adding (not `pk is None`): these models all have
        # UUIDField(default=uuid.uuid4) primary keys, so pk is set even on
        # inserts. This also protects the `Model(pk=existing).save()` forced
        # insert from scheduling a deletion of the live row's file.
        if instance._state.adding:
            return
        # `save(update_fields=...)` narrowing: a save that doesn't touch the
        # file fields (e.g. soft_delete's update_fields=["deleted_at"]) must
        # not pay the lookup nor risk a false "cleared" detection.
        update_fields = kwargs.get("update_fields")
        relevant = [
            f for f in field_names
            if update_fields is None or f in update_fields
        ]
        if not relevant:
            return
        # all_objects where it exists: a trashed row still owns its file and
        # its stored name is just as authoritative for replacement detection.
        manager = getattr(sender, "all_objects", sender._default_manager)
        stored = manager.filter(pk=instance.pk).values(*relevant).first()
        if stored is None:
            return
        pending = {}
        for field_name in relevant:
            old_name = stored[field_name]
            new_file = getattr(instance, field_name, None)
            new_name = new_file.name if new_file else ""
            if old_name and old_name != new_name:
                pending[field_name] = old_name
        if pending:
            setattr(instance, _PENDING_ATTR, pending)
    return receiver


def _make_post_save_receiver(field_names):
    """SCHEDULE the stashed old files' deletion — the UPDATE has succeeded
    by the time post_save fires, so even in autocommit (where on_commit runs
    immediately) the row already points at the new file."""
    del field_names  # the stash carries the field names

    def receiver(sender, instance, **kwargs):
        if kwargs.get("raw"):
            return
        # pop (not getattr+set): consume exactly once.
        pending = instance.__dict__.pop(_PENDING_ATTR, None)
        if not pending:
            return
        for field_name, old_name in pending.items():
            storage = sender._meta.get_field(field_name).storage
            _schedule_storage_delete(storage, old_name)
    return receiver


def register_media_cleanup():
    """Wire the cleanup receivers for every registry entry. Called from
    CoreConfig.ready(); dispatch_uid keeps repeated calls idempotent."""
    for model_label, field_names in MEDIA_CLEANUP_REGISTRY.items():
        model = apps.get_model(model_label)
        post_delete.connect(
            _make_post_delete_receiver(field_names),
            sender=model,
            weak=False,
            dispatch_uid=f"media-cleanup-delete:{model_label}",
        )
        pre_save.connect(
            _make_pre_save_receiver(field_names),
            sender=model,
            weak=False,
            dispatch_uid=f"media-cleanup-detect:{model_label}",
        )
        post_save.connect(
            _make_post_save_receiver(field_names),
            sender=model,
            weak=False,
            dispatch_uid=f"media-cleanup-replace:{model_label}",
        )
