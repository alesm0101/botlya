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

    def get_actions(self, request):
        # Custom admin actions skip has_change_permission (e.g. allauth's
        # "Mark as verified" on EmailAddress). Non-superusers keep only
        # Django's bulk delete, which checks the delete permission per row.
        actions = super().get_actions(request)
        if request.user.is_superuser:
            return actions
        return {name: action for name, action in actions.items() if name == "delete_selected"}

    # Secrets a read-only viewer must not see: allauth confirmation keys
    # (would complete someone's pending email change), OAuth tokens and the
    # Google app secret.
    secret_fields = ("key", "token", "token_secret", "secret")

    def get_fields(self, request, obj=None):
        fields = super().get_fields(request, obj)
        if request.user.is_superuser:
            return fields
        return [f for f in fields if f not in self.secret_fields]

    def get_list_display(self, request):
        display = super().get_list_display(request)
        if request.user.is_superuser:
            return display
        return [f for f in display if f not in self.secret_fields and f != "truncated_token"]

    def get_search_fields(self, request):
        fields = super().get_search_fields(request)
        if request.user.is_superuser:
            return fields
        return [f for f in fields if f.lstrip("^=@") not in self.secret_fields]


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


def _record_owner(obj):
    """The user an identity/membership row belongs to (direct `user` FK, or
    through SocialToken.account / EmailConfirmation.email_address)."""
    for path in ("user", "account.user", "email_address.user"):
        target = obj
        for attr in path.split("."):
            target = getattr(target, attr, None)
            if target is None:
                break
        if target is not None:
            return target
    return None


def _owned_by_other_platform_account(request, obj):
    owner = _record_owner(obj)
    return (
        owner is not None
        and not request.user.is_superuser
        and owner.pk != request.user.pk
        and (owner.is_staff or owner.is_superuser)
    )


class ProtectPlatformAccountsMixin:
    """Rows owned by another staff/superuser account are read-only for plain
    staff (same rule as UserAdmin and the team API's `protected_account`)."""

    def formfield_for_foreignkey(self, db_field, request, **kwargs):
        # Plain staff can't create a row for — or re-point a row to — another
        # platform account: only regular users (and themselves) are offered.
        if db_field.name == "user" and not request.user.is_superuser:
            from django.db.models import Q

            from accounts.models import User

            kwargs["queryset"] = User.objects.filter(
                Q(is_staff=False, is_superuser=False) | Q(pk=request.user.pk)
            )
        return super().formfield_for_foreignkey(db_field, request, **kwargs)

    def has_change_permission(self, request, obj=None):
        if obj is not None and _owned_by_other_platform_account(request, obj):
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if obj is not None and _owned_by_other_platform_account(request, obj):
            return False
        return super().has_delete_permission(request, obj)
