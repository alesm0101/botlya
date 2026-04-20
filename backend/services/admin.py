from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Service, ServiceCategory


@admin.register(ServiceCategory)
class ServiceCategoryAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "workspace", "created_at")
    list_filter = ("workspace",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Service)
class ServiceAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "category", "price", "duration_minutes", "status", "locale", "workspace")
    list_filter = ("status", "workspace", "category", "locale")
    search_fields = ("name", "slug", "description")
    prepopulated_fields = {"slug": ("name",)}
