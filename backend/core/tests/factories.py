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
    `User.objects.create_user` kwargs as keyword args.

    `is_tenant_owner=True` flips the `TenantMembership.is_owner` flag.

    If `email` is missing, generates a unique `<username>-<uuid>@test.local`
    so the User.email unique constraint never blocks tests that only need
    to differentiate by username.
    """
    user_kwargs.setdefault("active_workspace", workspace)
    # The workspace already determines the tenant; accept a redundant
    # `tenant=` kwarg (lots of callers still pass it for clarity) but
    # don't forward it to `User.objects.create_user`, which would
    # otherwise hit the removed legacy shim.
    redundant_tenant = user_kwargs.pop("tenant", None)
    if redundant_tenant is not None and redundant_tenant != workspace.tenant:
        raise ValueError(
            "create_user_with_membership: `tenant` kwarg must match workspace.tenant",
        )
    branch = user_kwargs.pop("branch", None)
    if not user_kwargs.get("email"):
        username = user_kwargs.get("username", "user")
        user_kwargs["email"] = f"{username}-{uuid.uuid4().hex[:8]}@test.local"
    user = User.objects.create_user(**user_kwargs)
    TenantMembership.objects.update_or_create(
        user=user, tenant=workspace.tenant,
        defaults={"is_owner": is_tenant_owner, "branch": branch},
    )
    WorkspaceMembership.objects.create(user=user, workspace=workspace, role=role)
    return user


def create_tenant_membership(user, tenant, *, is_owner=False, branch=None):
    """Idempotent helper to attach a user to a tenant in tests."""
    membership, _ = TenantMembership.objects.update_or_create(
        user=user, tenant=tenant,
        defaults={"is_owner": is_owner, "branch": branch},
    )
    return membership


def create_user_with_tenant(*, tenant, is_owner=False, branch=None, **user_kwargs):
    """Create a User and attach them to `tenant` via TenantMembership.

    The canonical replacement for the legacy
    `User.objects.create_user(..., tenant=X, is_tenant_owner=True, branch=Y)`
    test pattern. The shim that accepted those kwargs on the manager
    was removed (production code creates the membership explicitly via
    `accept_invite` and friends); this helper centralizes the
    "user + tenant" composition for tests.

    Pass standard `User.objects.create_user` kwargs as keyword args
    (`email`, `password`, `username`, `first_name`, `last_name`,
    `is_staff`, `is_superuser`, ...).
    """
    user = User.objects.create_user(**user_kwargs)
    TenantMembership.objects.update_or_create(
        user=user, tenant=tenant,
        defaults={"is_owner": is_owner, "branch": branch},
    )
    return user
