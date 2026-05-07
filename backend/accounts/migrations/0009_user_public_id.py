# Generated for ClickUp task 86c9pgpj4 — User.public_id (customer number).

import secrets

from django.db import migrations, models


# Mirrors `accounts.models.PUBLIC_ID_*`. Inlined here so the data migration
# never relies on the live model's behavior — historical migrations should
# stay idempotent regardless of future model changes.
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_PREFIX = "BTL-"
_SUFFIX_LEN = 6
_MAX_RETRIES = 10


def _generate(existing):
    """Return a fresh BTL-XXXXXX not in `existing` (a set of strings already used)."""
    for _ in range(_MAX_RETRIES):
        suffix = "".join(secrets.choice(_ALPHABET) for _ in range(_SUFFIX_LEN))
        candidate = f"{_PREFIX}{suffix}"
        if candidate not in existing:
            return candidate
    raise RuntimeError(
        f"Could not generate a unique public_id for backfill after {_MAX_RETRIES} attempts."
    )


def backfill_public_ids(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    used = set(User.objects.exclude(public_id="").values_list("public_id", flat=True))
    qs = User.objects.filter(public_id="").only("pk")
    for user in qs.iterator():
        new_id = _generate(used)
        used.add(new_id)
        user.public_id = new_id
        user.save(update_fields=["public_id"])


def noop_reverse(apps, schema_editor):
    """Reverse: the field will be removed entirely by AddField's reverse, so no work needed here."""
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0008_alter_user_managers_alter_user_username'),
    ]

    operations = [
        # Step 1: add the column without a unique constraint so the data
        # migration can run without violating uniqueness on an empty column.
        migrations.AddField(
            model_name='user',
            name='public_id',
            field=models.CharField(blank=True, default='', editable=False, max_length=12),
            preserve_default=False,
        ),
        # Step 2: fill every row with a unique BTL-XXXXXX.
        migrations.RunPython(backfill_public_ids, noop_reverse),
        # Step 3: now that every row has a value, enforce uniqueness (the
        # unique constraint adds the b-tree index implicitly).
        migrations.AlterField(
            model_name='user',
            name='public_id',
            field=models.CharField(
                blank=True, editable=False, max_length=12, unique=True,
                help_text='Stable, public-facing customer identifier (e.g. BTL-A4F7B2). Auto-generated at create-time, never changes. Safe to expose to the user, support, and external integrations — opposite to `id` which is the internal FK and stays internal. API immutability is enforced at the boundary (PATCH /me/ only accepts ME_EDITABLE_FIELDS), not at the model level.',
            ),
        ),
    ]
