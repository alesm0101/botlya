"""Test helpers for creating Users with WorkspaceMembership in one call.

Replaces the legacy `User.objects.create_user(..., role="editor", workspace=ws)`
pattern (the `role` field was removed from User; per-workspace roles now live
in `tenants.WorkspaceMembership`).
"""
from accounts.models import User
from tenants.models import WorkspaceMembership


def create_user_with_membership(*, workspace, role, is_tenant_owner=False, **user_kwargs):
    """Create a User and a WorkspaceMembership for `workspace` with `role`.

    The user's `workspace` field is set to `workspace` so it becomes the active
    workspace, mirroring the previous behavior of inline `workspace=` on User.
    Pass standard `User.objects.create_user` kwargs (username, password, email,
    tenant, branch, etc.) as keyword args.
    """
    user_kwargs.setdefault("workspace", workspace)
    user_kwargs["is_tenant_owner"] = is_tenant_owner
    user = User.objects.create_user(**user_kwargs)
    WorkspaceMembership.objects.create(user=user, workspace=workspace, role=role)
    return user
