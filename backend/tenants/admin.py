from django.contrib import admin

from billing.models import Subscription
from core.admin import TenantAdminMixin
from core.admin_mixins import (
    AdminAuditMixin,
    ProtectPlatformAccountsMixin,
    SuperuserOnlyWriteMixin,
    _owned_by_other_platform_account,
)

from .memberships import drop_tenant_workspace_access
from .models import Tenant, TenantBranch, TenantMembership, TenantProfile, Workspace, WorkspaceMembership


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
    list_display = ("name", "public_id", "slug", "active", "require_2fa", "created_at")
    list_filter = ("active", "require_2fa")
    search_fields = ("public_id", "name", "slug")
    readonly_fields = ("public_id",)
    prepopulated_fields = {"slug": ("name",)}
    inlines = [TenantProfileInline, WorkspaceInline, SubscriptionInline]


@admin.register(TenantBranch)
class TenantBranchAdmin(TenantAdminMixin, admin.ModelAdmin):
    list_display = ("name", "type", "tenant", "phone", "email", "is_main")
    list_filter = ("type", "is_main", "tenant")
    search_fields = ("name", "phone", "email")


@admin.register(Workspace)
class WorkspaceAdmin(admin.ModelAdmin):
    list_display = ("name", "tenant", "slug", "active", "default_locale")
    list_filter = ("active", "tenant")
    search_fields = ("name", "slug")
    prepopulated_fields = {"slug": ("name",)}


@admin.register(WorkspaceMembership)
class WorkspaceMembershipAdmin(AdminAuditMixin, ProtectPlatformAccountsMixin, admin.ModelAdmin):
    list_display = ("user", "workspace", "role", "created_at")
    list_filter = ("role", "workspace")
    search_fields = ("user__username", "user__email", "workspace__name")
    autocomplete_fields = ("user", "workspace")


@admin.register(TenantMembership)
class TenantMembershipAdmin(AdminAuditMixin, ProtectPlatformAccountsMixin, SuperuserOnlyWriteMixin, admin.ModelAdmin):
    list_display = ("user", "tenant", "is_owner", "branch", "created_at")
    list_filter = ("is_owner", "tenant")
    search_fields = ("user__username", "user__email", "tenant__name")
    autocomplete_fields = ("user", "tenant", "branch")

    def has_delete_permission(self, request, obj=None):
        # Removing a plain member is operational (staff may, e.g. when
        # deleting a non-owner user, whose memberships cascade); removing an
        # owner is an ownership change (superuser-only). Rows of other
        # platform accounts stay protected either way.
        if obj is not None and _owned_by_other_platform_account(request, obj):
            return False
        if obj is not None and not obj.is_owner and not request.user.is_superuser:
            return admin.ModelAdmin.has_delete_permission(self, request, obj)
        return super().has_delete_permission(request, obj)

    # Leaving a tenant also drops access to its workspaces (as in the team
    # API), otherwise the user keeps editing a tenant they no longer belong to.
    def delete_model(self, request, obj):
        from django.db import transaction

        with transaction.atomic():
            super().delete_model(request, obj)
            drop_tenant_workspace_access(request.user, obj.user, obj.tenant_id)

    def delete_queryset(self, request, queryset):
        from django.db import transaction

        with transaction.atomic():
            pairs = list(queryset.select_related("user").values_list("user_id", "tenant_id"))
            super().delete_queryset(request, queryset)
            from accounts.models import User

            users = User.objects.in_bulk({user_id for user_id, _ in pairs})
            for user_id, tenant_id in pairs:
                drop_tenant_workspace_access(request.user, users[user_id], tenant_id)
