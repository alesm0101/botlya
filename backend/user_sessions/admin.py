from django.contrib import admin

from core.admin_mixins import AdminAuditMixin, ProtectPlatformAccountsMixin

from .models import UserSession


@admin.register(UserSession)
class UserSessionAdmin(AdminAuditMixin, ProtectPlatformAccountsMixin, admin.ModelAdmin):
    # `session_key` IS the session cookie: whoever reads it can act as that
    # user (including an admin session that already passed OTP). Never
    # render or search it — only a short, non-usable prefix.
    list_display = (
        "user", "ip_address", "user_agent_short", "is_hijack",
        "last_activity_at", "created_at",
    )
    list_filter = ("is_hijack", "user__tenant_memberships__tenant")
    search_fields = ("user__email", "user__public_id", "ip_address")
    fields = (
        "user", "session_key_prefix", "user_agent", "ip_address", "is_hijack",
        "created_at", "last_activity_at",
    )
    readonly_fields = fields
    ordering = ("-last_activity_at",)

    def has_add_permission(self, request):
        return False

    # Deleting the row must end the session it mirrors, otherwise the
    # session stays alive and disappears from every "revoke" list.
    def delete_model(self, request, obj):
        from django.contrib.sessions.models import Session

        from django.db import transaction

        with transaction.atomic():
            Session.objects.filter(session_key=obj.session_key).delete()
            super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        from django.contrib.sessions.models import Session

        from django.db import transaction

        with transaction.atomic():
            Session.objects.filter(session_key__in=list(queryset.values_list("session_key", flat=True))).delete()
            super().delete_queryset(request, queryset)

    def has_view_permission(self, request, obj=None):
        # Sessions of other platform accounts are superuser-only.
        if obj is not None and self._is_other_platform_account(request, obj):
            return False
        return super().has_view_permission(request, obj)

    def get_queryset(self, request):
        qs = super().get_queryset(request)
        if request.user.is_superuser:
            return qs
        from django.db.models import Q

        return qs.filter(Q(user__is_staff=False, user__is_superuser=False) | Q(user=request.user))

    @staticmethod
    def _is_other_platform_account(request, obj):
        user = obj.user
        return (
            not request.user.is_superuser
            and user.pk != request.user.pk
            and (user.is_staff or user.is_superuser)
        )

    @admin.display(description="Session")
    def session_key_prefix(self, obj):
        return f"{obj.session_key[:6]}…"

    def user_agent_short(self, obj):
        return (obj.user_agent or "")[:60]
    user_agent_short.short_description = "User agent"
