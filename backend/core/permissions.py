from rest_framework.permissions import BasePermission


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
    """

    def has_permission(self, request, view):
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
        )


class IsTenantAdmin(BasePermission):
    """
    Tenant admin: role is superadmin or admin.
    """

    ALLOWED_ROLES = ("superadmin", "admin")

    def has_permission(self, request, view):
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and request.user.role in self.ALLOWED_ROLES
        )


class IsTenantEditor(BasePermission):
    """
    Tenant editor: role is superadmin, admin, or editor.
    """

    ALLOWED_ROLES = ("superadmin", "admin", "editor")

    def has_permission(self, request, view):
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and request.user.role in self.ALLOWED_ROLES
        )


class IsTenantViewer(BasePermission):
    """
    Tenant viewer: any role within a tenant (superadmin, admin, editor, viewer).
    """

    ALLOWED_ROLES = ("superadmin", "admin", "editor", "viewer")

    def has_permission(self, request, view):
        return (
            request.user
            and request.user.is_authenticated
            and getattr(request, "tenant", None) is not None
            and request.user.role in self.ALLOWED_ROLES
        )
