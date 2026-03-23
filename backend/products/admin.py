from django.contrib import admin

from core.admin import TenantAdminMixin

from .models import Category, Product, ProductImage


@admin.register(Category)
class CategoryAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "tenant", "created_at")
    list_filter = ("tenant",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}


class ProductImageInline(admin.TabularInline):
    model = ProductImage
    extra = 1


@admin.register(Product)
class ProductAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "category", "price", "stock", "active", "tenant")
    list_filter = ("active", "tenant", "category")
    search_fields = ("name", "slug", "description")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [ProductImageInline]
