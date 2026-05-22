from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from tenants.models import TenantMembership, WorkspaceMembership

from .models import User


class TenantMembershipInline(admin.TabularInline):
    model = TenantMembership
    extra = 0
    autocomplete_fields = ["tenant", "branch"]
    fields = ("tenant", "is_owner", "branch", "created_at")
    readonly_fields = ("created_at",)


class WorkspaceMembershipInline(admin.TabularInline):
    model = WorkspaceMembership
    extra = 0
    autocomplete_fields = ["workspace"]
    fields = ("workspace", "role", "created_at")
    readonly_fields = ("created_at",)


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = (
        "email", "public_id", "username", "active_workspace", "is_active",
    )
    list_filter = ("active_workspace", "is_active", "is_staff")
    search_fields = ("public_id", "username", "email", "first_name", "last_name")
    readonly_fields = ("public_id",)

    fieldsets = BaseUserAdmin.fieldsets + (
        ("Identifier", {"fields": ("public_id",)}),
        ("Workspace", {"fields": ("active_workspace",)}),
    )

    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        ("Workspace", {"fields": ("active_workspace",)}),
    )

    inlines = [TenantMembershipInline, WorkspaceMembershipInline]
