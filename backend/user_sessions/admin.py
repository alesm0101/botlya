from django.contrib import admin

from .models import UserSession


@admin.register(UserSession)
class UserSessionAdmin(admin.ModelAdmin):
    list_display = (
        "user", "ip_address", "user_agent_short", "is_hijack",
        "last_activity_at", "created_at",
    )
    list_filter = ("is_hijack", "user__tenant_memberships__tenant")
    search_fields = (
        "user__email", "user__public_id", "ip_address", "session_key",
    )
    readonly_fields = (
        "user", "session_key", "user_agent", "ip_address", "is_hijack",
        "created_at", "last_activity_at",
    )
    ordering = ("-last_activity_at",)

    def has_add_permission(self, request):
        return False

    def user_agent_short(self, obj):
        return (obj.user_agent or "")[:60]
    user_agent_short.short_description = "User agent"
