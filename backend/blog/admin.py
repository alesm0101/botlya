from django.contrib import admin

from core.admin import TenantAdminMixin

from .models import Post, PostCategory


@admin.register(PostCategory)
class PostCategoryAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "tenant", "created_at")
    list_filter = ("tenant",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Post)
class PostAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("title", "slug", "category", "author", "status", "featured", "published_at", "tenant")
    list_filter = ("status", "featured", "tenant", "category")
    search_fields = ("title", "slug", "content")
    prepopulated_fields = {"slug": ("title",)}
    date_hierarchy = "published_at"
    raw_id_fields = ("author",)
