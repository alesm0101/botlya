from rest_framework.permissions import BasePermission


def _is_staff(request):
    """Check if the user is a platform staff member (bypasses tenant checks)."""
    return (
        request.user
        and request.user.is_authenticated
        and request.user.is_staff
    )


def _is_tenant_owner(request, tenant=None):
    """Resolve tenant ownership from `TenantMembership.is_owner`.

    When `tenant` is None, falls back to `request.tenant_membership`
    cached by `TenantMiddleware` (i.e. the active tenant). When `tenant`
    is provided, hits the DB to look up the specific (user, tenant)
    membership — used by `_has_object_role` for cross-workspace checks
    where the object's tenant may differ from the active one.
    """
    user = getattr(request, "user", None)
    if user is None or not user.is_authenticated:
        return False
    if tenant is None:
        membership = getattr(request, "tenant_membership", None)
        return bool(membership and membership.is_owner)
    tenant_id = getattr(tenant, "pk", tenant)
    return user.tenant_memberships.filter(tenant_id=tenant_id, is_owner=True).exists()


def _obj_workspace(obj):
    """Resolve the workspace for a model instance.

    The instance itself may be a Workspace (WorkspaceViewSet detail).
    Most resources have a direct `workspace` FK. Nested rows (translations,
    blocks) point to a parent that has the FK. We walk a small allow-list
    of attribute paths so a single helper covers every model.
    """
    from tenants.models import Workspace

    if isinstance(obj, Workspace):
        return obj
    workspace = getattr(obj, "workspace", None)
    if workspace is not None:
        return workspace
    for parent_attr in ("page", "service", "category", "product", "post", "block", "gallery_image"):
        parent = getattr(obj, parent_attr, None)
        if parent is not None:
            workspace = getattr(parent, "workspace", None)
            if workspace is not None:
                return workspace
            # One more hop: PageBlockTranslation -> block -> page -> workspace,
            # or PageBlockGalleryImageTranslation -> gallery_image -> block -> page.
            for grand_attr in ("page", "service", "block"):
                grandparent = getattr(parent, grand_attr, None)
                if grandparent is not None:
                    workspace = getattr(grandparent, "workspace", None)
                    if workspace is not None:
                        return workspace
                    great = getattr(grandparent, "page", None)
                    if great is not None:
                        workspace = getattr(great, "workspace", None)
                        if workspace is not None:
                            return workspace
    return None


def _user_role_at_workspace(user, workspace):
    """User's WorkspaceMembership role at the given workspace, or None."""
    if user is None or not user.is_authenticated or workspace is None:
        return None
    from tenants.models import WorkspaceMembership

    membership = (
        WorkspaceMembership.objects.filter(user=user, workspace=workspace)
        .only("role")
        .first()
    )
    return membership.role if membership else None


def _has_object_role(request, obj, allowed_roles):
    """Object-level role check used by has_object_permission overrides.

    Returns True if the request's user has any of the allowed roles on the
    object's workspace, OR is a tenant owner of the workspace's tenant, OR
    is a platform staff. Mirrors the bypass ladder used in has_permission
    but reads the workspace off the instance instead of the active session.
    """
    if _is_staff(request):
        return True
    user = request.user
    if user is None or not user.is_authenticated:
        return False
    workspace = _obj_workspace(obj)
    if workspace is None:
        return False
    if _is_tenant_owner(request, tenant=workspace.tenant_id):
        return True
    return _user_role_at_workspace(user, workspace) in allowed_roles


class IsSuperAdmin(BasePermission):
    """
    Platform-level superadmin: staff user without any tenant membership.
    Used for platform management operations.
    """

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated and request.user.is_staff):
            return False
        return not request.user.tenant_memberships.exists()


class IsTenantMember(BasePermission):
    """
    Any authenticated user that belongs to a tenant (i.e. has at least
    one `TenantMembership` and the request resolves to an active tenant).
    Staff users bypass this check.
    """

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
        )


class IsTenantOwner(BasePermission):
    """
    Cross-workspace authority within a tenant: create/delete workspaces,
    billing, invite users to the tenant. Backed by `TenantMembership.is_owner`
    for the request's active tenant. Staff users bypass this check.
    """

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and _is_tenant_owner(request)
        )


class IsTenantAdmin(BasePermission):
    """
    Workspace admin: role for the active workspace is `admin`.
    Resolved from request.role (set by TenantMiddleware from WorkspaceMembership).
    Staff users bypass this check. Tenant owners (per TenantMembership)
    also bypass — they have authority over all content in their tenant.

    has_object_permission additionally checks the role on the *instance's*
    workspace (via WorkspaceMembership) so multi-workspace users can act on
    a resource without first switching their active workspace.
    """

    ALLOWED_ROLES = ("admin",)

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            # No active tenant — defer judgement to has_object_permission for
            # detail/action endpoints. List/create still need the active
            # workspace context, so callers without that context will still
            # fail when get_queryset enforces it for list, or when
            # has_object_permission denies the row for detail.
            return True
        if _is_tenant_owner(request):
            return True
        return getattr(request, "role", None) in self.ALLOWED_ROLES

    def has_object_permission(self, request, view, obj):
        return _has_object_role(request, obj, self.ALLOWED_ROLES)


class IsTenantOwnerOrWorkspaceAdmin(BasePermission):
    """Tenant owner OR workspace admin for the active workspace.

    Used for workspace-level mutations (rename, slug, activate/deactivate,
    locale settings) that a tenant owner should be allowed to perform on any
    workspace in their tenant — even without a WorkspaceMembership row — and
    that a workspace admin should also be allowed to perform on the workspace
    they're admin of.

    Backed by `TenantMembership.is_owner` OR `request.role == 'admin'`. Staff
    users bypass. Object-level check applies the same logic against the
    instance's workspace.
    """

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            return False
        if _is_tenant_owner(request):
            return True
        return getattr(request, "role", None) == "admin"

    def has_object_permission(self, request, view, obj):
        return _has_object_role(request, obj, ("admin",))


class IsTenantEditor(BasePermission):
    """
    Workspace editor or admin: role for the active workspace is `admin` or `editor`.
    Resolved from request.role (set by TenantMiddleware from WorkspaceMembership).
    Staff users bypass this check. Tenant owners (per TenantMembership) also
    bypass — they have authority over all content in their tenant.

    has_object_permission additionally checks the role on the *instance's*
    workspace.
    """

    ALLOWED_ROLES = ("admin", "editor")

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            return False
        if _is_tenant_owner(request):
            return True
        return getattr(request, "role", None) in self.ALLOWED_ROLES

    def has_object_permission(self, request, view, obj):
        return _has_object_role(request, obj, self.ALLOWED_ROLES)


class IsTenantViewer(BasePermission):
    """
    Workspace viewer or above: any active-workspace role (admin, editor, viewer).
    Resolved from request.role (set by TenantMiddleware from WorkspaceMembership).
    Staff users bypass this check. Tenant owners (per TenantMembership) also
    bypass — they have authority over all content in their tenant.

    has_object_permission additionally checks the role on the *instance's*
    workspace.
    """

    ALLOWED_ROLES = ("admin", "editor", "viewer")

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            return False
        if _is_tenant_owner(request):
            return True
        return getattr(request, "role", None) in self.ALLOWED_ROLES

    def has_object_permission(self, request, view, obj):
        return _has_object_role(request, obj, self.ALLOWED_ROLES)
