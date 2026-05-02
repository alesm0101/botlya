"""Test helpers for creating Users with WorkspaceMembership in one call.

Per-workspace roles live in `tenants.WorkspaceMembership`; the User's
`active_workspace` FK is just the currently selected workspace (UI session
state).
"""
import uuid

from accounts.models import User
from tenants.models import WorkspaceMembership


def create_user_with_membership(*, workspace, role, is_tenant_owner=False, **user_kwargs):
    """Create a User and a WorkspaceMembership for `workspace` with `role`.

    The user's `active_workspace` field is set to `workspace` so it becomes
    the currently selected workspace. Pass standard `User.objects.create_user`
    kwargs (username, password, email, tenant, branch, etc.) as keyword args.

    If `email` is missing, generates a unique `<username>-<uuid>@test.local`
    so the User.email unique constraint never blocks tests that only need
    to differentiate by username.
    """
    user_kwargs.setdefault("active_workspace", workspace)
    user_kwargs["is_tenant_owner"] = is_tenant_owner
    if not user_kwargs.get("email"):
        username = user_kwargs.get("username", "user")
        user_kwargs["email"] = f"{username}-{uuid.uuid4().hex[:8]}@test.local"
    user = User.objects.create_user(**user_kwargs)
    WorkspaceMembership.objects.create(user=user, workspace=workspace, role=role)
    return user
