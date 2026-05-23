from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import Tenant, TenantMembership, Workspace, WorkspaceMembership


@receiver(post_save, sender=Tenant)
def create_default_workspace(sender, instance, created, **kwargs):
    if created:
        Workspace.objects.create(tenant=instance, name="Default", supported_locales=["es"])


@receiver(post_save, sender=WorkspaceMembership)
def ensure_tenant_membership(sender, instance, created, **kwargs):
    """Whenever a `WorkspaceMembership` is saved, make sure the user also
    holds a `TenantMembership` for the workspace's tenant.

    Closes a structural gap exposed when a user gets workspace access
    without going through the invite flow (e.g. an admin manually adding
    a row via Django admin, a test fixture, or a future endpoint that
    grants per-workspace access without thinking about tenant
    pertenence). Without this signal, the user appears in the
    workspace but `user.tenants[]` (driven by `TenantMembership`) does
    not list the tenant, so the SPA tenant switcher hides it and
    `request.tenant_membership` is None.

    Skips platform staff users without an existing TenantMembership —
    `IsSuperAdmin` is defined as "staff AND no tenant memberships", so
    auto-creating a row here would silently strip a staff's super-admin
    status the first time they're added to a workspace. Staff with an
    existing TenantMembership (already operating inside a tenant) are
    not affected.

    The signal is idempotent — `get_or_create` is a no-op when the row
    already exists. It does NOT touch `is_owner` on existing rows
    (workspace pertenence is not authority over the tenant)."""
    if not created:
        return
    from accounts.models import User

    user = User.objects.filter(pk=instance.user_id).only("id", "is_staff").first()
    if user is None:
        return
    if user.is_staff and not TenantMembership.objects.filter(user_id=user.id).exists():
        return
    TenantMembership.objects.get_or_create(
        user_id=instance.user_id,
        tenant_id=instance.workspace.tenant_id,
        defaults={"is_owner": False},
    )
