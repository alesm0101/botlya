from django.contrib import admin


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
        if request.user.is_staff and getattr(request.user, "tenant", None) is None:
            return qs
        tenant = getattr(request.user, "tenant", None)
        if tenant is not None:
            return qs.filter(tenant=tenant)
        return qs

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        tenant = getattr(request.user, "tenant", None)
        if tenant is not None and not (request.user.is_staff and tenant is None):
            model = db_field.related_model
            if hasattr(model, "tenant"):
                kwargs["queryset"] = model.objects.filter(tenant=tenant)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def save_model(self, request, obj, form, change):
        if not change and not obj.tenant_id:
            tenant = getattr(request.user, "tenant", None)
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
        if request.user.is_staff and getattr(request.user, "workspace", None) is None:
            return qs
        workspace = getattr(request.user, "workspace", None)
        if workspace is not None:
            return qs.filter(workspace=workspace)
        return qs

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        workspace = getattr(request.user, "workspace", None)
        if workspace is not None:
            model = db_field.related_model
            if hasattr(model, "workspace"):
                kwargs["queryset"] = model.objects.filter(workspace=workspace)
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def save_model(self, request, obj, form, change):
        if not change and not getattr(obj, "workspace_id", None):
            workspace = getattr(request.user, "workspace", None)
            if workspace is not None:
                obj.workspace = workspace
        super().save_model(request, obj, form, change)
