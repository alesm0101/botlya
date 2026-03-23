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


class IsTenantAdmin(BasePermission):
    """
    Tenant admin: role is superadmin or admin.
    Staff users bypass this check.
    """

    ALLOWED_ROLES = ("superadmin", "admin")

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and request.user.role in self.ALLOWED_ROLES
        )


class IsTenantEditor(BasePermission):
    """
    Tenant editor: role is superadmin, admin, or editor.
    Staff users bypass this check.
    """

    ALLOWED_ROLES = ("superadmin", "admin", "editor")

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and request.user.role in self.ALLOWED_ROLES
        )


class IsTenantViewer(BasePermission):
    """
    Tenant viewer: any role within a tenant (superadmin, admin, editor, viewer).
    Staff users bypass this check.
    """

    ALLOWED_ROLES = ("superadmin", "admin", "editor", "viewer")

    def has_permission(self, request, view):
        if _is_staff(request):
            return True
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and request.user.role in self.ALLOWED_ROLES
        )
