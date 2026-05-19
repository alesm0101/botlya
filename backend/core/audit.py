"""Helper to append rows to `core.AuditLog`.

Called explicitly from viewsets (not via signals) so only HTTP-driven user
actions get audited. Bulk ops, migrations, management commands and the shell
do not generate entries.
"""
from .models import AuditLog


def log_action(*, user, action, instance, workspace=None, metadata=None):
    """Append an AuditLog row for a successful user action.

    Args:
        user: the request.user (or None for anonymous / API-key contexts).
        action: one of AuditLog.ACTION_CHOICES values.
        instance: the model instance the action was performed on.
        workspace: optional override; defaults to instance.workspace if present.
        metadata: optional dict (e.g. {"changed_fields": [...], "target_locale": "en"}).
    """
    return AuditLog.objects.create(
        user=user if user and getattr(user, "is_authenticated", False) else None,
        workspace=workspace or getattr(instance, "workspace", None),
        action=action,
        model_name=type(instance).__name__,
        object_id=str(instance.pk),
        object_repr=str(instance)[:255],
        metadata=metadata or {},
    )


def diff_changed_fields(before_dict, after_instance, fields):
    """Return the subset of `fields` whose value on `after_instance` differs
    from the snapshot in `before_dict`. Used by `perform_update` hooks to
    populate metadata.changed_fields.

    Two normalisation steps the naive `getattr` version got wrong:
      * `model_to_dict` (used to build `before_dict`) returns FK fields as
        the related pk. `getattr(instance, "fk_field")` returns the related
        instance. To compare apples-to-apples we run `model_to_dict` on the
        after-instance too — FK pk vs FK pk.
      * `auto_now` fields (`updated_at` etc.) change on every save by
        design. Filter them out so they don't pollute every diff.
    """
    from django.forms.models import model_to_dict

    after_dict = model_to_dict(after_instance, fields=fields)
    auto_now_fields = {
        f.name for f in after_instance._meta.concrete_fields
        if getattr(f, "auto_now", False)
    }
    return [
        f for f in fields
        if f not in auto_now_fields and before_dict.get(f) != after_dict.get(f)
    ]
