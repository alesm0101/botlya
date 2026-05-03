"""Backfill `WorkspaceMembership(role='admin')` for every tenant owner in
every active workspace of their tenant where they don't already have one.

Fixes data created before the auto-membership-on-create flow shipped
(workspace creation now auto-adds the creator as admin), and any other
case where an `is_tenant_owner=True` user happened to own a workspace
without an explicit membership row. Idempotent.
"""
from django.db import migrations


def backfill(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    Workspace = apps.get_model("tenants", "Workspace")
    WorkspaceMembership = apps.get_model("tenants", "WorkspaceMembership")

    owners = User.objects.filter(is_tenant_owner=True, tenant__isnull=False)
    for owner in owners:
        # Active, non-soft-deleted workspaces of the owner's tenant.
        workspaces = Workspace.objects.filter(
            tenant_id=owner.tenant_id,
            active=True,
            deleted_at__isnull=True,
        )
        for ws in workspaces:
            WorkspaceMembership.objects.get_or_create(
                user=owner,
                workspace=ws,
                defaults={"role": "admin"},
            )


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("tenants", "0003_workspace_deleted_at"),
        ("accounts", "0005_rename_workspace_to_active_workspace"),
    ]

    operations = [
        migrations.RunPython(backfill, reverse_noop),
    ]
