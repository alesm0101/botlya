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


def admin_workspace_ids(user: "User", *, tenant) -> set:
    """Set of workspace IDs the caller can administer **inside `tenant`**.

    `tenant` is keyword-required (a `Tenant` instance or its id, or
    explicit None). Passing `None` is now interpreted as "no tenant
    context at all" and returns an empty set — even for staff. This
    closes the blast radius where a multi-tenant staff with no
    `active_workspace` could mutate memberships across every tenant
    they happen to belong to. Mutation endpoints already resolve the
    target tenant from `?workspace=` or the active workspace; if
    neither yields a tenant, the mutation should refuse cleanly
    rather than fan out cross-tenant.

    - `tenant=None`            → set() (defensive).
    - Django staff             → every workspace in `tenant`.
    - Tenant owner of `tenant` → every workspace in `tenant`.
    - Workspace admin          → only the workspaces in `tenant` where
                                 they hold `WorkspaceMembership(role=admin)`.
    - Anyone else              → set().

    The previous "tenant=None means any" semantics is now exposed via
    `has_any_team_authority(user)` (boolean only — does NOT enumerate
    the workspaces).
    """
    if not user or not user.is_authenticated or tenant is None:
        return set()
    tenant_id = _resolve_tenant_id(tenant)
    if user.is_staff:
        return set(
            Workspace.objects.filter(tenant_id=tenant_id)
            .values_list("id", flat=True)
        )
    if is_owner_of(user, tenant_id):
        return set(
            Workspace.objects.filter(tenant_id=tenant_id)
            .values_list("id", flat=True)
        )
    return set(
        WorkspaceMembership.objects
        .filter(user=user, role="admin", workspace__tenant_id=tenant_id)
        .values_list("workspace_id", flat=True)
    )


def has_any_team_authority(user: "User") -> bool:
    """Coarse boolean: "does this user have team-mutation authority
    *somewhere*?" Used as the top-level gate on per-member endpoints
    (`_has_team_authority` in views) so a plain editor / viewer in the
    same tenant cannot use them as a covert read channel. The actual
    mutation scope is still derived from the request's resolved tenant
    via `admin_workspace_ids(user, tenant=...)`; this helper merely
    decides whether the request gets to attempt the mutation at all."""
    if not user or not user.is_authenticated:
        return False
    if user.is_staff:
        return True
    if user_owner_tenant_ids(user):
        return True
    return WorkspaceMembership.objects.filter(user=user, role="admin").exists()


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
    """Only owners and superusers can promote / demote tenant owners.

    Ownership is reserved for superusers among platform accounts (see
    docs/ARCHITECTURE.md, "Staff vs superuser"): plain staff can invite
    members with workspace roles but not create or remove owners.

    `tenant` scopes the check to a specific tenant when provided; without
    it the helper answers "does this caller have promotion authority
    anywhere?" — kept for callers that already constrain the target
    elsewhere.
    """
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    if tenant is None:
        return bool(user_owner_tenant_ids(user))
    return is_owner_of(user, tenant)
