from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from tenants.models import WorkspaceMembership

from .models import User


class WorkspaceMembershipInline(admin.TabularInline):
    model = WorkspaceMembership
    extra = 0
    autocomplete_fields = ["workspace"]
    fields = ("workspace", "role", "created_at")
    readonly_fields = ("created_at",)


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = (
        "username", "email", "tenant", "active_workspace", "is_tenant_owner", "branch", "is_active",
    )
    list_filter = ("is_tenant_owner", "tenant", "active_workspace", "is_active", "is_staff")
    search_fields = ("username", "email", "first_name", "last_name")

    fieldsets = BaseUserAdmin.fieldsets + (
        ("Tenant", {"fields": ("tenant", "is_tenant_owner", "active_workspace", "branch")}),
    )

    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        ("Tenant", {"fields": ("tenant", "is_tenant_owner", "active_workspace", "branch")}),
    )

    inlines = [WorkspaceMembershipInline]
