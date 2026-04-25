"""Data migration: convert legacy User.role into per-workspace WorkspaceMembership rows
and promote `superadmin` users to `is_tenant_owner=True`.

Mapping:
- role == "superadmin"        -> is_tenant_owner=True; if workspace exists, also create
                                 a WorkspaceMembership with role="admin"
- role in {"admin","editor","viewer"} and user has a workspace
                              -> create WorkspaceMembership with the same role
- no workspace                -> skip (orphan / platform user)
"""
from django.db import migrations


SUPERADMIN = "superadmin"
WORKSPACE_ROLES = {"admin", "editor", "viewer"}


def migrate_roles_forward(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    WorkspaceMembership = apps.get_model("tenants", "WorkspaceMembership")

    for user in User.objects.all():
        legacy_role = getattr(user, "role", None)
        workspace_id = user.workspace_id

        promote_owner = legacy_role == SUPERADMIN
        membership_role = "admin" if legacy_role == SUPERADMIN else legacy_role

        if promote_owner and not user.is_tenant_owner:
            user.is_tenant_owner = True
            user.save(update_fields=["is_tenant_owner"])

        if workspace_id and membership_role in WORKSPACE_ROLES:
            WorkspaceMembership.objects.update_or_create(
                user_id=user.id,
                workspace_id=workspace_id,
                defaults={"role": membership_role},
            )


def migrate_roles_backward(apps, schema_editor):
    """Best-effort reverse: drop all memberships and clear is_tenant_owner.

    Cannot perfectly restore User.role because by the time this runs in reverse,
    the field is gone. The follow-up migration that drops User.role handles that
    on its own reverse path (re-adds the field with the default).
    """
    User = apps.get_model("accounts", "User")
    WorkspaceMembership = apps.get_model("tenants", "WorkspaceMembership")
    WorkspaceMembership.objects.all().delete()
    User.objects.filter(is_tenant_owner=True).update(is_tenant_owner=False)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0002_user_is_tenant_owner"),
        ("tenants", "0002_workspacemembership"),
    ]

    operations = [
        migrations.RunPython(migrate_roles_forward, migrate_roles_backward),
    ]
