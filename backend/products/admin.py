from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Category, Product, ProductImage


@admin.register(Category)
class CategoryAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "workspace", "created_at")
    list_filter = ("workspace",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}


class ProductImageInline(admin.TabularInline):
    model = ProductImage
    extra = 1


@admin.register(Product)
class ProductAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "category", "price", "stock", "status", "workspace")
    list_filter = ("status", "workspace", "category")
    search_fields = ("name", "slug", "description")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [ProductImageInline]
