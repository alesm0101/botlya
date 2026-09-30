from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.utils.translation import gettext_lazy as _

from core.audit import log_action
from tenants.models import TenantMembership, WorkspaceMembership

from .emails import sync_primary_email_address
from .forms import UserAdminChangeForm, UserAdminCreationForm
from .models import User

# Creation-form password inputs are audited under a single field name, and
# only ever by name: never log values.
PASSWORD_FORM_FIELDS = {"password1", "password2", "usable_password"}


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

    # Admin writes bypass the API viewsets, so they log to `core.AuditLog`
    # here (`metadata.source = "admin"`), and keep allauth's `EmailAddress`
    # in sync with `User.email`.

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if not change or "email" in form.changed_data:
            sync_primary_email_address(obj)
        log_action(
            user=request.user,
            action="update" if change else "create",
            instance=obj,
            metadata={"source": "admin", "changed_fields": _audit_fields(form)},
        )

    def save_related(self, request, form, formsets, change):
        # Runs after the membership inlines are saved, so a user created
        # together with their membership in one submit keeps the workspace.
        super().save_related(request, form, formsets, change)
        user = form.instance
        workspace = user.active_workspace
        if workspace is not None and not _can_access_workspace(user, workspace):
            user.active_workspace = None
            user.save(update_fields=["active_workspace"])
            self.message_user(
                request,
                _(
                    "Active workspace was cleared: the user has no membership in it "
                    "and does not own its tenant. Add a membership, then set it again."
                ),
                level=messages.WARNING,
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

    def delete_model(self, request, obj):
        log_action(user=request.user, action="delete", instance=obj, metadata={"source": "admin"})
        super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        for obj in queryset:
            log_action(user=request.user, action="delete", instance=obj, metadata={"source": "admin"})
        super().delete_queryset(request, queryset)
