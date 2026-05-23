"""Backfill TenantMembership rows from User.tenant / User.is_tenant_owner / User.branch.

Idempotent: re-running the migration produces no duplicates (one row per
(user, tenant)). Safe to run against an empty DB (no-op) and against any
existing seed/test data.

After this migration runs, the next one drops the `tenant`, `is_tenant_owner`,
and `branch` columns from `accounts_user`.
"""

from django.db import migrations


def backfill_tenant_memberships(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    TenantMembership = apps.get_model("tenants", "TenantMembership")

    qs = User.objects.filter(tenant__isnull=False).only(
        "id", "tenant_id", "is_tenant_owner", "branch_id"
    )
    for user in qs.iterator(chunk_size=500):
        TenantMembership.objects.update_or_create(
            user_id=user.id,
            tenant_id=user.tenant_id,
            defaults={
                "is_owner": bool(user.is_tenant_owner),
                "branch_id": user.branch_id,
            },
        )


def reverse_backfill(apps, schema_editor):
    """Best-effort reverse: collapse memberships back into the legacy User
    columns. Only meaningful when the user has exactly one membership — a
    multi-tenant state cannot be represented in the old schema. Kept simple
    so the migration is reversible during local development."""

    User = apps.get_model("accounts", "User")
    TenantMembership = apps.get_model("tenants", "TenantMembership")

    # `User.tenant_id` / `is_tenant_owner` / `branch_id` may not exist anymore
    # depending on which migrations have been applied. Use raw `update()` so
    # the model-level field check doesn't trip.
    for user in User.objects.only("id"):
        membership = (
            TenantMembership.objects.filter(user_id=user.id).order_by("created_at").first()
        )
        if membership is None:
            continue
        User.objects.filter(pk=user.id).update(
            tenant_id=membership.tenant_id,
            is_tenant_owner=membership.is_owner,
            branch_id=membership.branch_id,
        )


class Migration(migrations.Migration):

    dependencies = [
        ("tenants", "0008_tenant_membership"),
        ("accounts", "0003_data_migrate_roles"),
    ]

    operations = [
        migrations.RunPython(backfill_tenant_memberships, reverse_backfill),
    ]
