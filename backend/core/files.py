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
- `pre_save` receivers compare the stored file name against the incoming
  one on updates; when it changed (image replacement, `clear_image`, logo
  clear) the OLD file is scheduled for deletion on commit.

Deleting eagerly is safe in this codebase because every upload gets a unique
UUID name (`hashed_*_upload` callables) — two rows never share a file.

Callbacks are best-effort by design: a storage failure after commit is
logged, never raised. The `purge_orphan_media` janitor command sweeps
anything left behind (plus the historical backlog from before this landed).

Soft deletes never touch files: `soft_delete()` saves with
`update_fields=["deleted_at"]`, which the `pre_save` receiver skips, and no
row is deleted so `post_delete` never fires.
"""
import logging

from django.apps import apps
from django.db import transaction
from django.db.models.signals import post_delete, pre_save

logger = logging.getLogger(__name__)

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
    def receiver(sender, instance, **kwargs):
        if instance.pk is None:
            return  # insert — nothing stored to replace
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
            return  # pk preset on a new row — still an insert
        for field_name in relevant:
            old_name = stored[field_name]
            new_file = getattr(instance, field_name, None)
            new_name = new_file.name if new_file else ""
            if old_name and old_name != new_name:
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
            dispatch_uid=f"media-cleanup-replace:{model_label}",
        )
