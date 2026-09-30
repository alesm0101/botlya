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
