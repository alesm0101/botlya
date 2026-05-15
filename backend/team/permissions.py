"""Permission helpers for team management.

These are NOT DRF permission classes — those operate at view-class
granularity, but our endpoints need workspace-scoped vs tenant-scoped
checks within a single endpoint (depending on the `?workspace=` param
or which fields the caller is mutating). Each view calls these helpers
explicitly and returns 403 / 404 appropriately.

Defense-in-depth rule: NEVER trust the frontend. Every endpoint
re-validates these permissions on every request, even if the SPA
already gates the UI.
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from tenants.models import Workspace, WorkspaceMembership

if TYPE_CHECKING:
    from accounts.models import User


def admin_workspace_ids(user: "User") -> set:
    """Set of workspace IDs the caller can administer.

    - Django staff with a tenant set: all workspaces of that tenant.
    - Tenant owner: all workspaces of their tenant.
    - Workspace admin: only the workspaces where they have role="admin".
    - Anyone else: empty.

    Note: cross-tenant operations for staff are a separate concern; in
    the SPA we always scope to `user.tenant`. Cross-tenant access goes
    through Django admin.
    """
    if not user or not user.is_authenticated:
        return set()
    if user.tenant_id is None:
        return set()
    if user.is_staff or user.is_tenant_owner:
        return set(
            Workspace.objects
            .filter(tenant_id=user.tenant_id)
            .values_list("id", flat=True)
        )
    return set(
        WorkspaceMembership.objects
        .filter(user=user, role="admin")
        .values_list("workspace_id", flat=True)
    )


def can_view_workspace_team(user: "User", workspace: Workspace) -> bool:
    """Workspace tab: needs admin role on this workspace, OR tenant owner
    of this workspace's tenant, OR Django staff."""
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True
    if user.is_tenant_owner and user.tenant_id == workspace.tenant_id:
        return True
    return WorkspaceMembership.objects.filter(
        user=user, workspace=workspace, role="admin",
    ).exists()


def can_view_platform_team(user: "User") -> bool:
    """Platform tab: tenant-wide visibility. Owner or staff only."""
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True
    return bool(user.is_tenant_owner and user.tenant_id is not None)


def can_promote_to_tenant_owner(user: "User") -> bool:
    """Only owners and staff can promote / demote tenant owners."""
    if not user or not user.is_authenticated:
        return False
    return user.is_staff or bool(user.is_tenant_owner)
