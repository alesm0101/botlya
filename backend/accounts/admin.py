from django.contrib import admin, messages
from django.contrib.admin.utils import unquote
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.core.mail import send_mail
from django.db import transaction
from django.utils.translation import gettext_lazy as _

from core.audit import log_action
from tenants.models import TenantMembership, WorkspaceMembership

from .emails import sync_primary_email_address
from .forms import UserAdminChangeForm, UserAdminCreationForm
from .models import User

# Creation-form password inputs are audited under a single field name, and
# only ever by name: never log values.
PASSWORD_FORM_FIELDS = {"password1", "password2", "usable_password"}


# Only superusers may edit these (see UserAdmin.get_readonly_fields).
PRIVILEGE_FIELDS = ("is_staff", "is_superuser", "groups", "user_permissions")


def _notify_email_changed(old_email, new_email):
    """Tell the previous address that an administrator changed the account
    email, so a typo or an unexpected edit is noticed."""
    send_mail(
        subject="Your Botlya account email was changed",
        message=(
            f"An administrator changed the email of your Botlya account from "
            f"{old_email} to {new_email}.\n\n"
            "If you did not expect this, contact support."
        ),
        from_email=None,
        recipient_list=[old_email],
    )


def _audit_fields(form):
    return sorted({"password" if name in PASSWORD_FORM_FIELDS else name for name in form.changed_data})


def _can_access_workspace(user, workspace):
    """Same reach rules the SPA/API use: staff, an explicit
    WorkspaceMembership, or ownership of the workspace's tenant."""
    return (
        user.is_staff
        or user.role_for(workspace) is not None
        or user.is_owner_of(workspace.tenant_id)
    )


class TenantMembershipInline(admin.TabularInline):
    model = TenantMembership
    extra = 0
    autocomplete_fields = ["tenant", "branch"]
    fields = ("tenant", "is_owner", "branch", "created_at")
    readonly_fields = ("created_at",)


class WorkspaceMembershipInline(admin.TabularInline):
    model = WorkspaceMembership
    extra = 0
    autocomplete_fields = ["workspace"]
    fields = ("workspace", "role", "created_at")
    readonly_fields = ("created_at",)


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = (
        "email", "public_id", "username", "active_workspace", "is_active",
    )
    list_filter = ("active_workspace", "is_active", "is_staff")
    search_fields = ("public_id", "username", "email", "first_name", "last_name")
    readonly_fields = ("public_id",)

    ordering = ("email",)

    # Built explicitly (not `BaseUserAdmin.fieldsets + ...`) because Django's
    # defaults are username-first; here email is the auth identifier and
    # `username` is only an optional display handle.
    fieldsets = (
        (None, {"fields": ("email", "password")}),
        (_("Personal info"), {"fields": ("first_name", "last_name", "username")}),
        (
            _("Permissions"),
            {"fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")},
        ),
        (_("Important dates"), {"fields": ("last_login", "date_joined")}),
        (_("Identifier"), {"fields": ("public_id",)}),
        (_("Workspace"), {"fields": ("active_workspace",)}),
    )

    form = UserAdminChangeForm
    add_form = UserAdminCreationForm
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": (
                    "email", "first_name", "last_name",
                    "usable_password", "password1", "password2",
                ),
            },
        ),
        (_("Workspace"), {"fields": ("active_workspace",)}),
    )

    inlines = [TenantMembershipInline, WorkspaceMembershipInline]

    # ---- Privilege boundaries --------------------------------------------
    # Setting an email marks it verified (see save_model), which Google SSO
    # auto-connect trusts. So a non-superuser staff member must not be able
    # to edit privileged accounts (or grant privileges): otherwise they could
    # point a superuser's email at a Google account they control.

    def get_readonly_fields(self, request, obj=None):
        fields = list(super().get_readonly_fields(request, obj))
        if not request.user.is_superuser:
            fields += list(PRIVILEGE_FIELDS)
        return fields

    def _is_protected(self, request, obj):
        return (
            obj is not None
            and not request.user.is_superuser
            and (obj.is_superuser or obj.is_staff)
        )

    def has_change_permission(self, request, obj=None):
        if self._is_protected(request, obj):
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if self._is_protected(request, obj):
            return False
        return super().has_delete_permission(request, obj)

    # ---- Writes: audit + allauth EmailAddress sync -----------------------
    # Admin writes bypass the API viewsets, so they log to `core.AuditLog`
    # here (`metadata.source = "admin"`, field names only), and keep
    # allauth's `EmailAddress` in sync with `User.email`.

    def save_model(self, request, obj, form, change):
        old_email = form.initial.get("email", "") if change else ""
        super().save_model(request, obj, form, change)
        # Compare normalized values: a case-only edit is not an email change.
        email_changed = change and old_email != obj.email
        fields = _audit_fields(form)
        if change and not email_changed and "email" in fields:
            fields.remove("email")
        metadata = {"source": "admin", "changed_fields": fields}
        if not change or email_changed:
            # The admin vouches for the address, so it is stored verified.
            # On a change, the previous owner is notified so a typo or an
            # unexpected edit can't go unnoticed.
            sync_primary_email_address(obj)
        if email_changed:
            metadata["email_change"] = {"from": old_email, "to": obj.email}
            _notify_email_changed(old_email, obj.email)
        log_action(
            user=request.user,
            action="update" if change else "create",
            instance=obj,
            metadata=metadata,
        )

    def save_related(self, request, form, formsets, change):
        # Runs after the membership inlines are saved, so a user created
        # together with their membership in one submit keeps the workspace.
        super().save_related(request, form, formsets, change)
        user = form.instance
        workspace = user.active_workspace
        if workspace is not None and not _can_access_workspace(user, workspace):
            reason = "unreachable"
            workspace = None
            self.message_user(
                request,
                _(
                    "Active workspace was cleared: the user has no membership in it "
                    "and does not own its tenant."
                ),
                level=messages.WARNING,
            )
        elif workspace is None:
            reason = "default"
        else:
            return
        # Land the user in a reachable workspace (same rule as /api/auth/me/),
        # otherwise an owner without a WorkspaceMembership gets 403s.
        new_workspace = workspace or user.default_workspace()
        if new_workspace == user.active_workspace:
            return
        user.active_workspace = new_workspace
        user.save(update_fields=["active_workspace"])
        log_action(
            user=request.user, action="update", instance=user,
            metadata={"source": "admin", "changed_fields": ["active_workspace"], "reason": reason},
        )

    def save_formset(self, request, form, formset, change):
        # Log deletions before saving: deleted instances lose their pk.
        for inline_form in formset.deleted_forms:
            if inline_form.instance.pk:
                log_action(
                    user=request.user, action="delete", instance=inline_form.instance,
                    metadata={"source": "admin"},
                )
        super().save_formset(request, form, formset, change)
        for obj in formset.new_objects:
            log_action(user=request.user, action="create", instance=obj, metadata={"source": "admin"})
        for obj, changed_fields in formset.changed_objects:
            log_action(
                user=request.user, action="update", instance=obj,
                metadata={"source": "admin", "changed_fields": sorted(changed_fields)},
            )

    def user_change_password(self, request, id, form_url=""):
        # Django's password page bypasses save_model; audit it here.
        response = super().user_change_password(request, id, form_url)
        if request.method == "POST" and response.status_code == 302:
            user = self.get_object(request, unquote(id))
            log_action(
                user=request.user, action="update", instance=user,
                metadata={"source": "admin", "changed_fields": ["password"]},
            )
        return response

    def _log_delete(self, request, user):
        # Memberships cascade with the user; log them too, before they go.
        for membership in (*user.tenant_memberships.all(), *user.memberships.all()):
            log_action(user=request.user, action="delete", instance=membership, metadata={"source": "admin"})
        log_action(user=request.user, action="delete", instance=user, metadata={"source": "admin"})

    def delete_model(self, request, obj):
        with transaction.atomic():
            self._log_delete(request, obj)
            super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        # Bulk "delete selected" runs outside a transaction; keep the audit
        # rows and the deletes all-or-nothing.
        with transaction.atomic():
            for obj in queryset:
                self._log_delete(request, obj)
            super().delete_queryset(request, queryset)
