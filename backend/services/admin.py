from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Service, ServiceBlock, ServiceCategory


@admin.register(ServiceCategory)
class ServiceCategoryAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "workspace", "created_at")
    list_filter = ("workspace",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}


class ServiceBlockInline(admin.TabularInline):
    model = ServiceBlock
    extra = 1


@admin.register(Service)
class ServiceAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "category", "price", "duration_minutes", "status", "workspace")
    list_filter = ("status", "workspace", "category")
    search_fields = ("name", "slug", "description")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [ServiceBlockInline]
