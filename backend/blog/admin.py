from django.contrib import admin

from core.admin import WorkspaceAdminMixin

from .models import Post, PostCategory, PostCategoryTranslation, PostTranslation


class PostCategoryTranslationInline(admin.TabularInline):
    model = PostCategoryTranslation
    extra = 0
    prepopulated_fields = {"slug": ("name",)}


@admin.register(PostCategory)
class PostCategoryAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("id", "workspace", "created_at")
    list_filter = ("workspace",)
    inlines = [PostCategoryTranslationInline]


class PostTranslationInline(admin.TabularInline):
    model = PostTranslation
    extra = 0
    prepopulated_fields = {"slug": ("title",)}


@admin.register(Post)
class PostAdmin(WorkspaceAdminMixin, admin.ModelAdmin):
    list_display = ("id", "category", "author", "status", "featured", "published_at", "workspace")
    list_filter = ("status", "featured", "workspace", "category")
    date_hierarchy = "published_at"
    raw_id_fields = ("author",)
    inlines = [PostTranslationInline]
