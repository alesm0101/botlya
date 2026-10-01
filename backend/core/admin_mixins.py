class SuperuserOnlyWriteMixin:
    """Admin mixin (ModelAdmin or inline): only superusers may add, change or
    delete; everyone else with the view permission gets a read-only view.

    Project rule: identity (email, password) and ownership (who is a tenant
    owner) are reserved for superusers; operational work stays available to
    staff. See docs/ARCHITECTURE.md ("Staff vs superuser").
    """

    def has_add_permission(self, request, *args, **kwargs):
        return request.user.is_superuser and super().has_add_permission(request, *args, **kwargs)

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser and super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser and super().has_delete_permission(request, obj)


class SuperuserOnlyGrantMixin:
    """Admin mixin: only superusers may add or change; delete keeps the
    normal model permissions.

    For identity records owned by a user (allauth EmailAddress /
    SocialAccount, 2FA devices): granting or editing one is an account
    takeover path, but revoking one is an operational action (and these rows
    cascade when a user is deleted, so blocking delete would block deleting
    any user).
    """

    def has_add_permission(self, request, *args, **kwargs):
        return request.user.is_superuser and super().has_add_permission(request, *args, **kwargs)

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser and super().has_change_permission(request, obj)
