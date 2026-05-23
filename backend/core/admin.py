from django.contrib import admin

from .models import AuditLog


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("timestamp", "user", "workspace", "action", "model_name", "object_repr")
    list_filter = ("action", "model_name", "workspace")
    search_fields = ("object_id", "object_repr", "user__username")
    readonly_fields = (
        "id", "user", "workspace", "action", "model_name", "object_id",
        "object_repr", "metadata", "timestamp",
    )
    ordering = ("-timestamp",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


def _admin_user_tenant(user):
    """Resolve the active tenant of a Django admin user.

    The admin doesn't carry middleware-resolved `request.tenant`; we
    derive it from the user's `active_workspace.tenant` (the same
    anchor the SPA uses).
    """
    if user is None or not user.is_authenticated:
        return None
    return user.resolved_tenant() if hasattr(user, "resolved_tenant") else None


class TenantAdminMixin:
    """
    Mixin for ModelAdmin classes that filters data by tenant.

    - Non-staff users only see data from their own tenant.
    - Staff users see all data.
    - Auto-sets tenant on save for non-staff users.
    - Limits FK dropdowns to the user's tenant for non-staff users.
    """

    def get_queryset(self, request):
        qs = super().get_queryset(request)
        tenant = _admin_user_tenant(request.user)
        if request.user.is_staff and tenant is None:
            return qs
        if tenant is not None:
            return qs.filter(tenant=tenant)
        return qs

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        tenant = _admin_user_tenant(request.user)
        if tenant is not None and not (request.user.is_staff and tenant is None):
            model = db_field.related_model
            if hasattr(model, "tenant"):
                kwargs["queryset"] = model.objects.filter(tenant=tenant)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def save_model(self, request, obj, form, change):
        if not change and not obj.tenant_id:
            tenant = _admin_user_tenant(request.user)
            if tenant is not None:
                obj.tenant = tenant
        super().save_model(request, obj, form, change)


class WorkspaceAdminMixin:
    """
    Mixin for ModelAdmin classes that filters data by workspace.

    - Non-staff users only see data from their own workspace.
    - Staff users see all data.
    - Auto-sets workspace on save for non-staff users.
    - Limits FK dropdowns to the user's workspace for non-staff users.
    """

    def get_queryset(self, request):
        qs = super().get_queryset(request)
        if request.user.is_staff and getattr(request.user, "active_workspace", None) is None:
            return qs
        workspace = getattr(request.user, "active_workspace", None)
        if workspace is not None:
            return qs.filter(workspace=workspace)
        return qs

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        workspace = getattr(request.user, "active_workspace", None)
        if workspace is not None:
            model = db_field.related_model
            if hasattr(model, "workspace"):
                kwargs["queryset"] = model.objects.filter(workspace=workspace)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def save_model(self, request, obj, form, change):
        if not change and not getattr(obj, "workspace_id", None):
            workspace = getattr(request.user, "active_workspace", None)
            if workspace is not None:
                obj.workspace = workspace
        super().save_model(request, obj, form, change)
