from django.contrib import admin

from billing.models import Subscription
from core.admin import TenantAdminMixin

from .models import Tenant, TenantBranch, TenantProfile, Workspace


class TenantProfileInline(admin.StackedInline):
    model = TenantProfile
    can_delete = False


class WorkspaceInline(admin.TabularInline):
    model = Workspace
    extra = 0
    prepopulated_fields = {"slug": ("name",)}


class SubscriptionInline(admin.StackedInline):
    model = Subscription
    extra = 0
    readonly_fields = ("stripe_customer_id", "stripe_subscription_id")


@admin.register(Tenant)
class TenantAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "active", "created_at")
    list_filter = ("active",)
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}
    inlines = [TenantProfileInline, WorkspaceInline, SubscriptionInline]


@admin.register(TenantBranch)
class TenantBranchAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("name", "type", "tenant", "phone", "email", "is_main")
    list_filter = ("type", "is_main", "tenant")
    search_fields = ("name", "phone", "email")
