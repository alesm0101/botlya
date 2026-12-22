from django.contrib import admin, messages
from django.contrib.admin.utils import unquote
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.utils.translation import gettext_lazy as _

from core.admin_mixins import AdminAuditMixin, SuperuserOnlyWriteMixin
from core.audit import log_action
from core.mail import email_language, render_email, send_mail_quietly
from tenants.memberships import drop_tenant_workspace_access
from tenants.models import TenantMembership, WorkspaceMembership

from .emails import revoke_identity_links, sync_primary_email_address
from .forms import StaffUserCreationForm, UserAdminChangeForm, UserAdminCreationForm
from .models import User

# Staff vs superuser (docs/ARCHITECTURE.md): identity (email, password) and
# ownership (tenant owners) are reserved for superusers; everything
# operational stays available to staff. An admin-set email is stored
# verified, which Google SSO auto-connect trusts, so editing identity is
# equivalent to taking over the account.

# Creation-form password inputs are audited under a single field name, and
# only ever by name: never log values.
PASSWORD_FORM_FIELDS = {"password1", "password2", "usable_password"}

# Only superusers may edit these (see UserAdmin.get_readonly_fields).
PRIVILEGE_FIELDS = ("is_staff", "is_superuser", "groups", "user_permissions")
IDENTITY_FIELDS = ("email",)


def _notify_email_changed(old_email, language):
    """Tell the previous address that an administrator changed the account
    email, so a typo or an unexpected edit is noticed. The new address is
    deliberately not included (it may be a correction the old holder must
    not learn). In the user's language, not the admin's."""
    subject, message = render_email("email_changed", {"by_admin": True}, language=language)
    send_mail_quietly(subject=subject, message=message, recipient_list=[old_email])


# Reverse accessors of the identity rows that cascade with a user (audited
# on delete).
IDENTITY_RELATIONS = ("emailaddress_set", "socialaccount_set", "totpdevice_set", "staticdevice_set")
# Rows under those (and sessions), counted in the delete audit row.
NESTED_RELATIONS = (
    "emailaddress_set__emailconfirmation_set", "socialaccount_set__socialtoken_set",
    "staticdevice_set__token_set", "sessions",
)


def _count(manager) -> int:
    """Row count from the prefetch cache when there is one (bulk delete,
    NESTED_RELATIONS), else a COUNT query — never loading rows to count."""
    cache = getattr(manager.instance, "_prefetched_objects_cache", {})
    name = manager.field.remote_field.cache_name
    if name in cache:
        return len(cache[name])
    return manager.count()


def _audit_fields(form):
    return sorted({"password" if name in PASSWORD_FORM_FIELDS else name for name in form.changed_data})


def _can_access_workspace(user, workspace):
    """Same reach rules the SPA/API use: staff, an explicit
    WorkspaceMembership, or ownership of the workspace's tenant — and only
    for a live workspace (same filters as `User.default_workspace`)."""
    if not workspace.active or workspace.deleted_at is not None or not workspace.tenant.active:
        return False
    return (
        user.is_staff
        or user.role_for(workspace) is not None
        or user.is_owner_of(workspace.tenant_id)
    )


class TenantMembershipInline(SuperuserOnlyWriteMixin, admin.TabularInline):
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

    # ---- Privilege boundaries (staff vs superuser) -------------------

    def get_readonly_fields(self, request, obj=None):
        fields = list(super().get_readonly_fields(request, obj))
        if not request.user.is_superuser:
            fields += list(PRIVILEGE_FIELDS)
            if obj is not None:
                # Creating a brand-new user with an email is fine; changing
                # an existing user's email is an identity change.
                fields += list(IDENTITY_FIELDS)
                # Deactivating a tenant owner can leave the tenant without an
                # active owner (ownership), and staff must not lock
                # themselves out either.
                if obj.pk == request.user.pk or self._is_owner(request, obj):
                    fields.append("is_active")
        return fields

    def _is_owner(self, request, obj):
        # Called several times per request (readonly fields, fieldsets…).
        cache = request.__dict__.setdefault("_admin_owner_cache", {})
        if obj.pk not in cache:
            cache[obj.pk] = obj.tenant_memberships.filter(is_owner=True).exists()
        return cache[obj.pk]

    def get_form(self, request, obj=None, **kwargs):
        if obj is None and not request.user.is_superuser:
            kwargs["form"] = StaffUserCreationForm
        return super().get_form(request, obj, **kwargs)

    def get_fieldsets(self, request, obj=None):
        fieldsets = super().get_fieldsets(request, obj)
        if request.user.is_superuser:
            return fieldsets
        # Plain staff never set passwords: drop the password widget on the
        # change page (it links to the superuser-only password page) and the
        # password inputs on the add page (StaffUserCreationForm).
        hidden = {"password", "usable_password", "password1", "password2"}
        return tuple(
            (name, {**opts, "fields": tuple(f for f in opts["fields"] if f not in hidden)})
            for name, opts in fieldsets
        )

    def _is_protected(self, request, obj):
        """Staff/superuser accounts other than your own are superuser-only."""
        return (
            obj is not None
            and not request.user.is_superuser
            and obj.pk != request.user.pk
            and (obj.is_superuser or obj.is_staff)
        )

    def has_change_permission(self, request, obj=None):
        if self._is_protected(request, obj):
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if self._is_protected(request, obj):
            return False
        if obj is not None and obj.pk == request.user.pk and not request.user.is_superuser:
            return False
        return super().has_delete_permission(request, obj)

    def get_deleted_objects(self, objs, request):
        # A user's identity rows (emails, Google links, 2FA devices) are
        # superuser-only to revoke one by one, but they go away with the user
        # itself: deleting a regular user stays operational for staff.
        deleted, model_count, perms_needed, protected = super().get_deleted_objects(objs, request)
        perms_needed -= {model._meta.verbose_name for model in _identity_models()}
        return deleted, model_count, perms_needed, protected

    # ---- Writes: one audit row per save + allauth EmailAddress sync ------
    # Admin writes bypass the API viewsets, so they log to `core.AuditLog`
    # here (`metadata.source = "admin"`, field names only). `save_model`
    # prepares the row and `save_related` (which runs after the inlines)
    # writes it, so a save produces a single row including any
    # `active_workspace` adjustment.

    def save_model(self, request, obj, form, change):
        # Read the stored email from the DB: for plain staff `email` is a
        # read-only field, so it isn't in `form.initial`, and an empty "old"
        # value would turn every edit into an email change (and verify an
        # address nobody confirmed).
        old_email = (
            User.objects.filter(pk=obj.pk).values_list("email", flat=True).first() or ""
            if change else ""
        )
        super().save_model(request, obj, form, change)
        # Stored emails are normalized: a case-only edit is not a change.
        email_changed = change and old_email != obj.email
        fields = _audit_fields(form)
        if change and not email_changed and "email" in fields:
            fields.remove("email")
        metadata = {"source": "admin", "changed_fields": fields}
        if not change or email_changed:
            # A superuser vouches for the address, so it is stored verified.
            # A user created by plain staff stays unverified until they prove
            # control of the inbox ("Forgot password").
            sync_primary_email_address(obj, verified=request.user.is_superuser)
            if not change and not request.user.is_superuser:
                self.message_user(
                    request,
                    _("User created without a password. They activate the account with “Forgot password”."),
                    level=messages.INFO,
                )
        if email_changed:
            metadata["email_change"] = {"from": old_email, "to": obj.email}
            # The old identity must not keep working: drop Google links
            # (they'd still log in as this user) and end every session.
            metadata["revoked"] = revoke_identity_links(
                obj, keep_session_key=request.session.session_key if obj.pk == request.user.pk else None,
            )
            # After commit: never notify about a change that rolled back,
            # and a mail failure never fails the save.
            language = email_language(user=obj)
            transaction.on_commit(lambda: _notify_email_changed(old_email, language))
        obj._admin_audit = ("update" if change else "create", metadata)

    def save_related(self, request, form, formsets, change):
        super().save_related(request, form, formsets, change)
        user = form.instance
        for tenant_id in getattr(user, "_left_tenant_ids", []):
            drop_tenant_workspace_access(request.user, user, tenant_id)
        action, metadata = user._admin_audit  # prepared by save_model
        workspace = user.active_workspace
        reachable = workspace is None or _can_access_workspace(user, workspace)
        # Land the user somewhere they can reach (same rule as
        # /api/auth/me/): on create when left empty, and whenever the chosen
        # workspace is unreachable. On change an admin may leave it empty on
        # purpose; /me assigns one at the next login.
        if not reachable or (workspace is None and not change):
            new_workspace = user.default_workspace()
            if new_workspace != workspace:
                user.active_workspace = new_workspace
                user.save(update_fields=["active_workspace"])
                if "active_workspace" not in metadata["changed_fields"]:
                    metadata["changed_fields"] = sorted([*metadata["changed_fields"], "active_workspace"])
                metadata["active_workspace_reason"] = "default" if reachable else "unreachable"
            if not reachable:
                if new_workspace is None:
                    msg = _("Active workspace was cleared: the user has no membership in it and does not own its tenant.")
                else:
                    msg = _(
                        "Active workspace was reassigned to “%(name)s”: the user has no membership "
                        "in the chosen one and does not own its tenant."
                    ) % {"name": new_workspace.name}
                self.message_user(request, msg, level=messages.WARNING)
        if action == "update" and not metadata["changed_fields"]:
            return  # nothing changed: no audit row
        log_action(user=request.user, action=action, instance=user, metadata=metadata)

    def save_formset(self, request, form, formset, change):
        # Log deletions before saving: deleted instances lose their pk.
        for inline_form in formset.deleted_forms:
            if inline_form.instance.pk:
                if formset.model is TenantMembership:
                    # Workspace access in that tenant goes too (save_related).
                    form.instance._left_tenant_ids = [
                        *getattr(form.instance, "_left_tenant_ids", []), inline_form.instance.tenant_id,
                    ]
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
        # Setting someone's password is an identity change: superuser-only.
        if not request.user.is_superuser:
            raise PermissionDenied
        # Django's password page bypasses save_model; audit it here, in the
        # same transaction as the change.
        with transaction.atomic():
            response = super().user_change_password(request, id, form_url)
            if request.method == "POST" and response.status_code == 302:
                user = self.get_object(request, unquote(id))
                log_action(
                    user=request.user, action="update", instance=user,
                    metadata={"source": "admin", "changed_fields": ["password"]},
                )
        return response

    def _log_delete(self, request, user):
        # Memberships and identity records cascade with the user; log them
        # too, before they go.
        cascaded = [*user.tenant_memberships.all(), *user.memberships.all()]
        for relation in IDENTITY_RELATIONS:
            cascaded += list(getattr(user, relation).all())
        for row in cascaded:
            log_action(user=request.user, action="delete", instance=row, metadata={"source": "admin"})
        # Rows nested under those (their text is a secret: recovery codes,
        # OAuth tokens, session keys) are recorded as counts on the user row.
        nested = {
            "EmailConfirmation": sum(_count(a.emailconfirmation_set) for a in user.emailaddress_set.all()),
            "SocialToken": sum(_count(a.socialtoken_set) for a in user.socialaccount_set.all()),
            "StaticToken": sum(_count(d.token_set) for d in user.staticdevice_set.all()),
            "UserSession": _count(user.sessions),
        }
        log_action(
            user=request.user, action="delete", instance=user,
            metadata={"source": "admin", "cascaded_counts": {k: v for k, v in nested.items() if v}},
        )

    def delete_model(self, request, obj):
        with transaction.atomic():
            self._log_delete(request, obj)
            super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        # Bulk "delete selected" runs outside a transaction; keep the audit
        # rows and the deletes all-or-nothing.
        with transaction.atomic():
            for obj in queryset.prefetch_related(
                "tenant_memberships", "memberships", *IDENTITY_RELATIONS, *NESTED_RELATIONS,
            ):
                self._log_delete(request, obj)
            super().delete_queryset(request, queryset)


# ---- Third-party admins: identity is superuser-only -----------------------
# These models can attach an email or a Google account to a user, expose 2FA
# secrets, or grant admin permissions — each is an account-takeover path.
# Revoking one (e.g. resetting 2FA) is an identity change too, so plain staff
# only get a read-only view.

def _restrict(model, mixin):
    if not admin.site.is_registered(model):
        return
    original = type(admin.site._registry[model])
    admin.site.unregister(model)
    admin.site.register(
        model,
        type(f"Restricted{original.__name__}", (AdminAuditMixin, mixin, original), {"__module__": __name__}),
    )


def _identity_models():
    """Per-user identity records (they cascade when the user is deleted)."""
    from allauth.account.models import EmailAddress, EmailConfirmation
    from allauth.socialaccount.models import SocialAccount, SocialToken
    from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
    from django_otp.plugins.otp_totp.models import TOTPDevice

    return (EmailAddress, EmailConfirmation, SocialAccount, SocialToken, TOTPDevice, StaticDevice, StaticToken)


def _register_identity_admins():
    from allauth.socialaccount.models import SocialApp
    from django.contrib.auth.models import Group, Permission

    for model in (*_identity_models(), SocialApp, Group, Permission):
        _restrict(model, SuperuserOnlyWriteMixin)


_register_identity_admins()
