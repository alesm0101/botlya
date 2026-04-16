from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Page, PageBlock


class PageBlockInline(admin.TabularInline):
    model = PageBlock
    extra = 1


@admin.register(Page)
class PageAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("title", "slug", "parent", "order", "status", "workspace")
    list_filter = ("status", "workspace", "parent")
    search_fields = ("title", "slug", "subtitle")
    prepopulated_fields = {"slug": ("title",)}
    inlines = [PageBlockInline]
