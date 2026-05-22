"""Test helpers for creating Users with TenantMembership + WorkspaceMembership.

Per-tenant ownership lives in `tenants.TenantMembership.is_owner`.
Per-workspace role lives in `tenants.WorkspaceMembership.role`.
The User's `active_workspace` FK is just the currently selected workspace.
"""
import uuid

from accounts.models import User
from tenants.models import TenantMembership, WorkspaceMembership


def create_user_with_membership(*, workspace, role, is_tenant_owner=False, **user_kwargs):
    """Create a User, a TenantMembership for `workspace.tenant`, and a
    WorkspaceMembership for `workspace` with `role`.

    The user's `active_workspace` field is set to `workspace` so it
    becomes the currently selected workspace. Pass standard
    `User.objects.create_user` kwargs as keyword args. Legacy `tenant`
    and `is_tenant_owner` kwargs are honored — `is_tenant_owner=True`
    creates an owner TenantMembership.

    If `email` is missing, generates a unique `<username>-<uuid>@test.local`
    so the User.email unique constraint never blocks tests that only need
    to differentiate by username.
    """
    user_kwargs.setdefault("active_workspace", workspace)
    # Default the tenant to the workspace's tenant so the legacy kwarg
    # path in UserManager._create_user materializes a TenantMembership.
    user_kwargs.setdefault("tenant", workspace.tenant)
    user_kwargs["is_tenant_owner"] = is_tenant_owner
    if not user_kwargs.get("email"):
        username = user_kwargs.get("username", "user")
        user_kwargs["email"] = f"{username}-{uuid.uuid4().hex[:8]}@test.local"
    user = User.objects.create_user(**user_kwargs)
    WorkspaceMembership.objects.create(user=user, workspace=workspace, role=role)
    return user


def create_tenant_membership(user, tenant, *, is_owner=False, branch=None):
    """Idempotent helper to attach a user to a tenant in tests."""
    membership, _ = TenantMembership.objects.update_or_create(
        user=user, tenant=tenant,
        defaults={"is_owner": is_owner, "branch": branch},
    )
    return membership
