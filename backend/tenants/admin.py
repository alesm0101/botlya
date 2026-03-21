from django.contrib import admin

from .models import Tenant


@admin.register(Tenant)
class TenantAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "plan", "active", "created_at")
    list_filter = ("active", "plan")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
