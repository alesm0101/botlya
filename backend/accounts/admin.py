from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ("username", "email", "tenant", "workspace", "role", "branch", "is_active")
    list_filter = ("role", "tenant", "workspace", "is_active", "is_staff")
    search_fields = ("username", "email", "first_name", "last_name")

    fieldsets = BaseUserAdmin.fieldsets + (
        ("Tenant & Role", {"fields": ("tenant", "workspace", "role", "branch")}),
    )

    add_fieldsets = BaseUserAdmin.add_fieldsets + (
        ("Tenant & Role", {"fields": ("tenant", "workspace", "role", "branch")}),
    )
