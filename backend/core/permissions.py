from rest_framework.permissions import BasePermission


def _is_staff(request):
    """Check if the user is a platform staff member (bypasses tenant checks)."""
    return (
        request.user
        and request.user.is_authenticated
        and request.user.is_staff
    )


class IsSuperAdmin(BasePermission):
    """
    Platform-level superadmin: staff user without a tenant.
    Used for platform management operations.
    """

    def has_permission(self, request, view):
        return (
            request.user
            and request.user.is_authenticated
            and request.user.is_staff
            and request.user.tenant is None
        )


class IsTenantMember(BasePermission):
    """
    Any authenticated user that belongs to a tenant.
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
    billing, invite users to the tenant. Backed by `User.is_tenant_owner`.
    Staff users bypass this check.
    """

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and bool(getattr(request.user, "is_tenant_owner", False))
        )


class IsTenantAdmin(BasePermission):
    """
    Workspace admin: role for the active workspace is `admin`.
    Resolved from request.role (set by TenantMiddleware from WorkspaceMembership).
    Staff users bypass this check. Tenant owners (`User.is_tenant_owner`)
    also bypass — they have authority over all content in their tenant.
    """

    ALLOWED_ROLES = ("admin",)

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            return False
        if bool(getattr(request.user, "is_tenant_owner", False)):
            return True
        return getattr(request, "role", None) in self.ALLOWED_ROLES


class IsTenantOwnerOrWorkspaceAdmin(BasePermission):
    """Tenant owner OR workspace admin for the active workspace.

    Used for workspace-level mutations (rename, slug, activate/deactivate,
    locale settings) that a tenant owner should be allowed to perform on any
    workspace in their tenant — even without a WorkspaceMembership row — and
    that a workspace admin should also be allowed to perform on the workspace
    they're admin of.

    Backed by `User.is_tenant_owner` OR `request.role == 'admin'`. Staff
    users bypass.
    """

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            return False
        if bool(getattr(request.user, "is_tenant_owner", False)):
            return True
        return getattr(request, "role", None) == "admin"


class IsTenantEditor(BasePermission):
    """
    Workspace editor or admin: role for the active workspace is `admin` or `editor`.
    Resolved from request.role (set by TenantMiddleware from WorkspaceMembership).
    Staff users bypass this check. Tenant owners (`User.is_tenant_owner`)
    also bypass — they have authority over all content in their tenant.
    """

    ALLOWED_ROLES = ("admin", "editor")

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            return False
        if bool(getattr(request.user, "is_tenant_owner", False)):
            return True
        return getattr(request, "role", None) in self.ALLOWED_ROLES


class IsTenantViewer(BasePermission):
    """
    Workspace viewer or above: any active-workspace role (admin, editor, viewer).
    Resolved from request.role (set by TenantMiddleware from WorkspaceMembership).
    Staff users bypass this check. Tenant owners (`User.is_tenant_owner`)
    also bypass — they have authority over all content in their tenant.
    """

    ALLOWED_ROLES = ("admin", "editor", "viewer")

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        if not (request.user and request.user.is_authenticated):
            return False
        if getattr(request, "tenant", None) is None:
            return False
        if bool(getattr(request.user, "is_tenant_owner", False)):
            return True
        return getattr(request, "role", None) in self.ALLOWED_ROLES
