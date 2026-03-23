from django.contrib import admin

from core.admin import TenantAdminMixin

from .models import Page, PageBlock


class PageBlockInline(admin.TabularInline):
    model = PageBlock
    extra = 1


@admin.register(Page)
class PageAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("title", "slug", "parent", "order", "active", "tenant")
    list_filter = ("active", "tenant", "parent")
    search_fields = ("title", "slug", "subtitle")
    prepopulated_fields = {"slug": ("title",)}
    inlines = [PageBlockInline]
