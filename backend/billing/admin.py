from django.contrib import admin

from core.admin import TenantAdminMixin

from .models import APIKey, Plan, Subscription


@admin.register(Plan)
class PlanAdmin(admin.ModelAdmin):
    list_display = (
        "name", "price_monthly", "max_products", "max_posts",
        "max_pages", "max_users", "max_api_requests_per_month", "active",
    )
    list_filter = ("active",)
    search_fields = ("name",)


@admin.register(Subscription)
class SubscriptionAdmin(admin.ModelAdmin):
    list_display = ("tenant", "plan", "status", "current_period_end")
    list_filter = ("status", "plan")
    search_fields = ("tenant__name",)


@admin.register(APIKey)
class APIKeyAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("name", "key", "tenant", "active", "last_used_at", "created_at")
    list_filter = ("active", "tenant")
    search_fields = ("name", "key")
    readonly_fields = ("key",)
