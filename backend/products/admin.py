from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Category, CategoryTranslation, Product, ProductImage, ProductTranslation


class CategoryTranslationInline(admin.TabularInline):
    model = CategoryTranslation
    extra = 0
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Category)
class CategoryAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("id", "workspace", "created_at")
    list_filter = ("workspace",)
    inlines = [CategoryTranslationInline]


class ProductImageInline(admin.TabularInline):
    model = ProductImage
    extra = 1


class ProductTranslationInline(admin.TabularInline):
    model = ProductTranslation
    extra = 0
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Product)
class ProductAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("id", "category", "price", "stock", "status", "workspace")
    list_filter = ("status", "workspace", "category")
    inlines = [ProductTranslationInline, ProductImageInline]
