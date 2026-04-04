from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Post, PostCategory


@admin.register(PostCategory)
class PostCategoryAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("name", "slug", "workspace", "created_at")
    list_filter = ("workspace",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Post)
class PostAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("title", "slug", "category", "author", "status", "featured", "published_at", "workspace")
    list_filter = ("status", "featured", "workspace", "category")
    search_fields = ("title", "slug", "content")
    prepopulated_fields = {"slug": ("title",)}
    date_hierarchy = "published_at"
    raw_id_fields = ("author",)
