# Generated for ClickUp task 86c9pgpj4 — Tenant.public_id (customer number).

import secrets

from django.db import migrations, models


# Mirrors `tenants.models.TENANT_PUBLIC_ID_*`. Inlined here so the data
# migration stays idempotent regardless of future model changes.
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_PREFIX = "BTL-T-"
_SUFFIX_LEN = 6
_MAX_RETRIES = 10


def _generate(existing):
    for _ in range(_MAX_RETRIES):
        suffix = "".join(secrets.choice(_ALPHABET) for _ in range(_SUFFIX_LEN))
        candidate = f"{_PREFIX}{suffix}"
        if candidate not in existing:
            return candidate
    raise RuntimeError(
        f"Could not generate a unique tenant public_id for backfill after {_MAX_RETRIES} attempts."
    )


def backfill_public_ids(apps, schema_editor):
    Tenant = apps.get_model("tenants", "Tenant")
    used = set(Tenant.objects.exclude(public_id="").values_list("public_id", flat=True))
    qs = Tenant.objects.filter(public_id="").only("pk")
    for tenant in qs.iterator():
        new_id = _generate(used)
        used.add(new_id)
        tenant.public_id = new_id
        tenant.save(update_fields=["public_id"])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('tenants', '0004_backfill_owner_memberships'),
    ]

    operations = [
        # Step 1: add the column without a unique constraint.
        migrations.AddField(
            model_name='tenant',
            name='public_id',
            field=models.CharField(blank=True, default='', editable=False, max_length=14),
            preserve_default=False,
        ),
        # Step 2: backfill every row with a unique BTL-T-XXXXXX.
        migrations.RunPython(backfill_public_ids, noop_reverse),
        # Step 3: enforce uniqueness.
        migrations.AlterField(
            model_name='tenant',
            name='public_id',
            field=models.CharField(
                blank=True, editable=False, max_length=14, unique=True,
                help_text="Stable, public-facing customer identifier (e.g. BTL-T-A4F7B2). Auto-generated at create-time, never changes. Shown to the user in /settings as 'Customer number' and used by support to identify the billing account. The `BTL-T-` prefix distinguishes tenant IDs from user IDs (`BTL-`) at a glance.",
            ),
        ),
    ]
