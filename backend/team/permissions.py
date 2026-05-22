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

from tenants.models import TenantMembership, Workspace, WorkspaceMembership

if TYPE_CHECKING:
    from accounts.models import User
    from tenants.models import Tenant


def _resolve_tenant_id(user_or_tenant) -> str | None:
    """Accept either a `Tenant` instance or a tenant id and return the id.
    Returns None when given None."""
    if user_or_tenant is None:
        return None
    return getattr(user_or_tenant, "pk", user_or_tenant)


def user_tenant_ids(user: "User") -> set:
    """Set of tenant IDs the user holds a `TenantMembership` in."""
    if not user or not user.is_authenticated:
        return set()
    return set(
        TenantMembership.objects.filter(user=user).values_list("tenant_id", flat=True)
    )


def user_owner_tenant_ids(user: "User") -> set:
    """Set of tenant IDs the user is a tenant owner of."""
    if not user or not user.is_authenticated:
        return set()
    return set(
        TenantMembership.objects.filter(user=user, is_owner=True)
        .values_list("tenant_id", flat=True)
    )


def is_owner_of(user: "User", tenant) -> bool:
    """Convenience: does the user own this specific tenant?"""
    if not user or not user.is_authenticated or tenant is None:
        return False
    tenant_id = _resolve_tenant_id(tenant)
    return TenantMembership.objects.filter(
        user=user, tenant_id=tenant_id, is_owner=True,
    ).exists()


def admin_workspace_ids(user: "User", tenant=None) -> set:
    """Set of workspace IDs the caller can administer.

    - Django staff with a tenant set: all workspaces of that tenant.
    - Tenant owner: all workspaces of every tenant they own
      (or just `tenant` if specified).
    - Workspace admin: only the workspaces where they have role="admin".
    - Anyone else: empty.
    """
    if not user or not user.is_authenticated:
        return set()
    tenant_ids = user_tenant_ids(user)
    if tenant is not None:
        tenant_ids = tenant_ids & {_resolve_tenant_id(tenant)}
    if not tenant_ids and not user.is_staff:
        return set()
    owner_ids = user_owner_tenant_ids(user)
    if tenant is not None:
        owner_ids = owner_ids & {_resolve_tenant_id(tenant)}
    if user.is_staff:
        # Staff sees every workspace; the resolver is normally narrowed
        # by an explicit `tenant` param, so respect that scope.
        qs = Workspace.objects.all()
        if tenant is not None:
            qs = qs.filter(tenant_id=_resolve_tenant_id(tenant))
        elif tenant_ids:
            qs = qs.filter(tenant_id__in=tenant_ids)
        return set(qs.values_list("id", flat=True))
    if owner_ids:
        return set(
            Workspace.objects.filter(tenant_id__in=owner_ids)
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
    if is_owner_of(user, workspace.tenant_id):
        return True
    return WorkspaceMembership.objects.filter(
        user=user, workspace=workspace, role="admin",
    ).exists()


def can_view_platform_team(user: "User", tenant=None) -> bool:
    """Platform tab: tenant-wide visibility. Owner or staff only.

    When `tenant` is None the caller is asking "do you own *any* tenant?"
    (used by the navigation entry visibility). When `tenant` is set the
    check is for that specific tenant.
    """
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True
    if tenant is None:
        return bool(user_owner_tenant_ids(user))
    return is_owner_of(user, tenant)


def can_promote_to_tenant_owner(user: "User", tenant=None) -> bool:
    """Only owners and staff can promote / demote tenant owners.

    `tenant` scopes the check to a specific tenant when provided; without
    it the helper answers "does this caller have promotion authority
    anywhere?" — kept for callers that already constrain the target
    elsewhere.
    """
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True
    if tenant is None:
        return bool(user_owner_tenant_ids(user))
    return is_owner_of(user, tenant)
