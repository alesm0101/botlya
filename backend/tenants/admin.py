from django.contrib import admin

from .models import Tenant, TenantBranch, TenantProfile


class TenantProfileInline(admin.StackedInline):
    model = TenantProfile
    can_delete = False


@admin.register(Tenant)
class TenantAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "active", "created_at")
    list_filter = ("active",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [TenantProfileInline]


@admin.register(TenantBranch)
class TenantBranchAdmin(admin.ModelAdmin):
    list_display = ("name", "type", "tenant", "phone", "email", "is_main")
    list_filter = ("type", "is_main", "tenant")
    search_fields = ("name", "phone", "email")
