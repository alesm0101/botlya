from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Page, PageBlock, PageBlockTranslation, PageTranslation


class PageTranslationInline(admin.TabularInline):
    model = PageTranslation
    extra = 0
    prepopulated_fields = {"slug": ("title",)}


class PageBlockInline(admin.TabularInline):
    model = PageBlock
    extra = 0


@admin.register(Page)
class PageAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("id", "type", "linked_service", "parent", "order", "status", "workspace")
    list_filter = ("type", "status", "workspace", "parent")
    raw_id_fields = ["linked_service"]
    inlines = [PageTranslationInline, PageBlockInline]


class PageBlockTranslationInline(admin.TabularInline):
    model = PageBlockTranslation
    extra = 0


@admin.register(PageBlock)
class PageBlockAdmin(admin.ModelAdmin):
    list_display = ("id", "page", "block_type", "order")
    list_filter = ("block_type",)
    inlines = [PageBlockTranslationInline]
