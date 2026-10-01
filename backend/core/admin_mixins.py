class SuperuserOnlyWriteMixin:
    """Admin mixin (ModelAdmin or inline): only superusers may add, change or
    delete; everyone else with the view permission gets a read-only view.

    Project rule: identity (email, password) and ownership (who is a tenant
    owner) are reserved for superusers; operational work stays available to
    staff. See docs/ARCHITECTURE.md ("Staff vs superuser").
    """

    def has_add_permission(self, request, *args, **kwargs):
        return request.user.is_superuser and super().has_add_permission(request, *args, **kwargs)

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser and super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser and super().has_delete_permission(request, obj)


class SuperuserOnlyGrantMixin:
    """Admin mixin: only superusers may add or change; delete keeps the
    normal model permissions.

    For identity records owned by a user (allauth EmailAddress /
    SocialAccount, 2FA devices): granting or editing one is an account
    takeover path, but revoking one is an operational action (and these rows
    cascade when a user is deleted, so blocking delete would block deleting
    any user).
    """

    def has_add_permission(self, request, *args, **kwargs):
        return request.user.is_superuser and super().has_add_permission(request, *args, **kwargs)

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser and super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        # Revoking is operational — except on platform accounts: plain staff
        # must not strip another staff/superuser's 2FA, email or Google link.
        if obj is not None and _owned_by_other_platform_account(request, obj):
            return False
        return super().has_delete_permission(request, obj)


class AdminAuditMixin:
    """Write `core.AuditLog` rows for admin create / update / delete
    (`metadata.source = "admin"`, changed field names only)."""

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        from core.audit import log_action

        fields = sorted(form.changed_data)
        if change and not fields:
            return
        log_action(
            user=request.user, action="update" if change else "create", instance=obj,
            metadata={"source": "admin", "changed_fields": fields},
        )

    def delete_model(self, request, obj):
        from django.db import transaction

        from core.audit import log_action

        with transaction.atomic():
            log_action(user=request.user, action="delete", instance=obj, metadata={"source": "admin"})
            super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        from django.db import transaction

        from core.audit import log_action

        with transaction.atomic():
            for obj in queryset:
                log_action(user=request.user, action="delete", instance=obj, metadata={"source": "admin"})
            super().delete_queryset(request, queryset)


def _owned_by_other_platform_account(request, obj):
    owner = getattr(obj, "user", None)
    return (
        owner is not None
        and not request.user.is_superuser
        and owner.pk != request.user.pk
        and (owner.is_staff or owner.is_superuser)
    )


class ProtectPlatformAccountsMixin:
    """Rows owned by another staff/superuser account are read-only for plain
    staff (same rule as UserAdmin and the team API's `protected_account`)."""

    def has_change_permission(self, request, obj=None):
        if obj is not None and _owned_by_other_platform_account(request, obj):
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if obj is not None and _owned_by_other_platform_account(request, obj):
            return False
        return super().has_delete_permission(request, obj)
