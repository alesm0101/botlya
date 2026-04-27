from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Service, ServiceCategory, ServiceCategoryTranslation, ServiceTranslation


class ServiceCategoryTranslationInline(admin.TabularInline):
    model = ServiceCategoryTranslation
    extra = 0
    prepopulated_fields = {"slug": ("name",)}


@admin.register(ServiceCategory)
class ServiceCategoryAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("id", "workspace", "created_at")
    list_filter = ("workspace",)
    inlines = [ServiceCategoryTranslationInline]


class ServiceTranslationInline(admin.TabularInline):
    model = ServiceTranslation
    extra = 0
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Service)
class ServiceAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("id", "category", "price", "duration_minutes", "status", "workspace")
    list_filter = ("status", "workspace", "category")
    inlines = [ServiceTranslationInline]
