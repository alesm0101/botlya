from allauth.account.models import EmailAddress
from django.forms.models import model_to_dict
from django.test import TestCase, override_settings
from django.urls import reverse

from accounts.emails import sync_primary_email_address
from accounts.forms import UserAdminChangeForm, UserAdminCreationForm
from accounts.models import User
from core.models import AuditLog
from tenants.models import Tenant, TenantMembership, Workspace

STRONG_PASSWORD = "Xk9!pQ2#vLm7"
EMAIL_TAKEN = "A user with that email already exists."

# Inline management forms rendered on the user add/change pages
# (TenantMembership -> related_name "tenant_memberships",
#  WorkspaceMembership -> related_name "memberships").
EMPTY_INLINES = {
    "tenant_memberships-TOTAL_FORMS": "0",
    "tenant_memberships-INITIAL_FORMS": "0",
    "memberships-TOTAL_FORMS": "0",
    "memberships-INITIAL_FORMS": "0",
}


def creation_data(**overrides):
    data = {
        "email": "ada@example.com",
        "first_name": "",
        "last_name": "",
        "usable_password": "true",
        "password1": STRONG_PASSWORD,
        "password2": STRONG_PASSWORD,
    }
    data.update(overrides)
    return data


def change_data(user, **overrides):
    """Bound data for UserAdminChangeForm mirroring the user's current state."""
    form = UserAdminChangeForm(instance=user)
    data = {}
    for name, value in model_to_dict(user).items():
        if name not in form.fields or name == "password":
            continue
        if name in ("groups", "user_permissions"):
            data[name] = [obj.pk for obj in value]
        elif value is None:
            data[name] = ""
        elif hasattr(value, "isoformat"):
            # The admin widget renders datetimes without microseconds, and
            # `BoundField.initial` strips them too; sending them would make
            # the field look changed.
            value = value.replace(microsecond=0)
            data[name] = value.isoformat()
            # The admin renders datetimes as a split date/time widget.
            data[f"{name}_0"] = value.date().isoformat()
            data[f"{name}_1"] = value.time().isoformat()
        else:
            data[name] = value
        # Fields with a callable default (e.g. `date_joined`) render a hidden
        # `initial-<name>` input that `has_changed` compares against.
        if form.fields[name].show_hidden_initial:
            for key in [k for k in data if k == name or k.startswith(f"{name}_")]:
                data[f"initial-{key}"] = data[key]
    data.update(overrides)
    return data


class UserAdminCreationFormTest(TestCase):
    """The admin "Add user" form must be keyed on email — the auth
    identifier (`USERNAME_FIELD = "email"`) — not Django's stock username."""

    def test_exposes_email_and_names_not_username(self):
        fields = UserAdminCreationForm().fields
        self.assertIn("email", fields)
        self.assertIn("first_name", fields)
        self.assertIn("last_name", fields)
        self.assertNotIn("username", fields)

    def test_email_required_names_optional(self):
        fields = UserAdminCreationForm().fields
        self.assertTrue(fields["email"].required)
        self.assertFalse(fields["first_name"].required)
        self.assertFalse(fields["last_name"].required)

    def test_empty_email_rejected(self):
        form = UserAdminCreationForm(data=creation_data(email=""))
        self.assertFalse(form.is_valid())
        self.assertIn("email", form.errors)

    def test_normalizes_email(self):
        form = UserAdminCreationForm(data=creation_data(email="  Ada@Example.COM "))
        self.assertTrue(form.is_valid(), form.errors)
        self.assertEqual(form.cleaned_data["email"], "ada@example.com")

    def test_nfkc_normalizes_fullwidth_characters(self):
        # Django's EmailValidator accepts a fullwidth domain (IDNA-valid);
        # NFKC folds "ｅｘａｍｐｌｅ" to ASCII "example".
        form = UserAdminCreationForm(data=creation_data(email="ada@ｅｘａｍｐｌｅ.com"))
        self.assertTrue(form.is_valid(), form.errors)
        self.assertEqual(form.cleaned_data["email"], "ada@example.com")

    def test_rejects_non_ascii_email(self):
        # Cyrillic "а" in the domain: a homoglyph of "example.com".
        form = UserAdminCreationForm(data=creation_data(email="ada@exаmple.com"))
        self.assertFalse(form.is_valid())
        self.assertIn("email", form.errors)

    def test_rejects_case_insensitive_duplicate_email(self):
        User.objects.create_user(email="ada@example.com", password="x")
        form = UserAdminCreationForm(data=creation_data(email="ADA@example.com"))
        self.assertFalse(form.is_valid())
        self.assertEqual(form.errors["email"], [EMAIL_TAKEN])

    def test_rejects_email_held_by_another_users_verified_email_address(self):
        other = User.objects.create_user(email="old@example.com", password="x")
        EmailAddress.objects.create(user=other, email="ada@example.com", verified=True, primary=False)
        form = UserAdminCreationForm(data=creation_data())
        self.assertFalse(form.is_valid())
        self.assertEqual(form.errors["email"], [EMAIL_TAKEN])

    def test_password_mismatch_rejected(self):
        form = UserAdminCreationForm(data=creation_data(password2=STRONG_PASSWORD + "x"))
        self.assertFalse(form.is_valid())
        self.assertIn("password2", form.errors)

    def test_weak_password_rejected(self):
        form = UserAdminCreationForm(data=creation_data(password1="12345678", password2="12345678"))
        self.assertFalse(form.is_valid())
        self.assertIn("password2", form.errors)

    def test_unusable_password_allowed(self):
        form = UserAdminCreationForm(
            data=creation_data(usable_password="false", password1="", password2="")
        )
        self.assertTrue(form.is_valid(), form.errors)
        user = form.save()
        self.assertFalse(user.has_usable_password())

    def test_save_persists_real_email_names_and_password(self):
        form = UserAdminCreationForm(data=creation_data(first_name="Ada", last_name="Lovelace"))
        self.assertTrue(form.is_valid(), form.errors)
        user = form.save()
        self.assertEqual(user.email, "ada@example.com")
        self.assertEqual(user.first_name, "Ada")
        self.assertEqual(user.last_name, "Lovelace")
        self.assertTrue(user.check_password(STRONG_PASSWORD))


class UserAdminChangeFormTest(TestCase):
    def setUp(self):
        self.existing = User.objects.create_user(email="ada@example.com", password="x")
        self.user = User.objects.create_user(email="bob@example.com", password="x")

    def test_rejects_case_only_duplicate_instead_of_500(self):
        form = UserAdminChangeForm(instance=self.user, data=change_data(self.user, email="ADA@example.com"))
        self.assertFalse(form.is_valid())
        self.assertEqual(form.errors["email"], [EMAIL_TAKEN])

    def test_keeping_own_email_is_valid(self):
        form = UserAdminChangeForm(instance=self.user, data=change_data(self.user, email="BOB@example.com"))
        self.assertTrue(form.is_valid(), form.errors)
        self.assertEqual(form.cleaned_data["email"], "bob@example.com")

    def test_username_stays_editable(self):
        form = UserAdminChangeForm(instance=self.user, data=change_data(self.user, username="bobby"))
        self.assertTrue(form.is_valid(), form.errors)
        self.assertEqual(form.save().username, "bobby")


class SyncPrimaryEmailAddressTest(TestCase):
    def test_leaves_single_verified_primary_row(self):
        user = User.objects.create_user(email="new@example.com", password="x")
        EmailAddress.objects.create(user=user, email="old@example.com", verified=True, primary=True)
        EmailAddress.objects.create(user=user, email="NEW@example.com", verified=False, primary=False)

        sync_primary_email_address(user)

        rows = list(EmailAddress.objects.filter(user=user))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].email, "new@example.com")
        self.assertTrue(rows[0].verified)
        self.assertTrue(rows[0].primary)


class UserAdminViewsTest(TestCase):
    def setUp(self):
        self.admin_user = User.objects.create_superuser(email="root@example.com", password="x")
        self.client.force_login(self.admin_user)
        self.add_url = reverse("admin:accounts_user_add")

    def _add(self, **overrides):
        data = {**creation_data(email="Owner@Botlya.com", first_name="Alex", last_name="M"), **EMPTY_INLINES}
        data.update(overrides)
        return self.client.post(self.add_url, data)

    def test_add_page_renders_email_not_username(self):
        response = self.client.get(self.add_url)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'name="email"')
        self.assertContains(response, 'name="first_name"')
        self.assertNotContains(response, 'name="username"')

    def test_add_view_creates_user_with_real_email(self):
        response = self._add()
        self.assertEqual(response.status_code, 302)
        user = User.objects.get(email="owner@botlya.com")
        self.assertNotIn("@test.invalid", user.email)
        self.assertEqual(user.first_name, "Alex")
        self.assertTrue(user.check_password(STRONG_PASSWORD))

    def test_add_view_creates_verified_primary_email_address(self):
        # Without it, allauth wipes the password on the first Google login
        # (SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT).
        self._add()
        user = User.objects.get(email="owner@botlya.com")
        address = EmailAddress.objects.get(user=user)
        self.assertEqual(address.email, "owner@botlya.com")
        self.assertTrue(address.verified)
        self.assertTrue(address.primary)

    def test_add_view_duplicate_email_shows_error(self):
        User.objects.create_user(email="owner@botlya.com", password="x")
        response = self._add()
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, EMAIL_TAKEN)
        self.assertEqual(User.objects.filter(email__iexact="owner@botlya.com").count(), 1)

    def test_admin_created_user_can_log_in_to_the_spa(self):
        self._add()
        self.client.logout()
        response = self.client.post(
            "/api/auth/login/",
            {"email": "owner@botlya.com", "password": STRONG_PASSWORD},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["email"], "owner@botlya.com")

    def test_add_view_writes_audit_log(self):
        self._add()
        user = User.objects.get(email="owner@botlya.com")
        entry = AuditLog.objects.get(model_name="User", object_id=str(user.pk), action="create")
        self.assertEqual(entry.user, self.admin_user)
        self.assertEqual(entry.metadata["source"], "admin")
        self.assertIn("email", entry.metadata["changed_fields"])
        # Field names only, never values.
        self.assertNotIn(STRONG_PASSWORD, str(entry.metadata))

    def test_active_workspace_without_membership_is_reset(self):
        tenant = Tenant.objects.create(name="Other")
        workspace = Workspace.objects.get(tenant=tenant)
        self._add(active_workspace=str(workspace.pk))
        user = User.objects.get(email="owner@botlya.com")
        self.assertIsNone(user.active_workspace)

    def test_active_workspace_kept_with_inline_owner_membership(self):
        tenant = Tenant.objects.create(name="Botlya")
        workspace = Workspace.objects.get(tenant=tenant)
        self._add(**{
            "active_workspace": str(workspace.pk),
            "tenant_memberships-TOTAL_FORMS": "1",
            "tenant_memberships-0-tenant": str(tenant.pk),
            "tenant_memberships-0-is_owner": "on",
        })
        user = User.objects.get(email="owner@botlya.com")
        self.assertEqual(user.active_workspace, workspace)
        self.assertTrue(TenantMembership.objects.filter(user=user, tenant=tenant, is_owner=True).exists())
        self.assertTrue(
            AuditLog.objects.filter(model_name="TenantMembership", action="create", metadata__source="admin").exists()
        )

    def test_change_email_syncs_email_address_and_audits(self):
        user = User.objects.create_user(email="old@example.com", password="x")
        sync_primary_email_address(user)
        url = reverse("admin:accounts_user_change", args=[user.pk])
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(url, change_data(user, email="new@example.com") | EMPTY_INLINES)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(
            list(EmailAddress.objects.filter(user=user).values_list("email", "verified", "primary")),
            [("new@example.com", True, True)],
        )
        entry = AuditLog.objects.get(model_name="User", object_id=str(user.pk), action="update")
        self.assertEqual(entry.metadata["changed_fields"], ["email"])

    def test_delete_view_writes_audit_log(self):
        user = User.objects.create_user(email="gone@example.com", password="x")
        response = self.client.post(
            reverse("admin:accounts_user_delete", args=[user.pk]), {"post": "yes"}
        )
        self.assertEqual(response.status_code, 302)
        self.assertTrue(
            AuditLog.objects.filter(model_name="User", object_id=str(user.pk), action="delete").exists()
        )

    def test_change_page_still_shows_username(self):
        user = User.objects.create_user(email="ada@example.com", password="x")
        response = self.client.get(reverse("admin:accounts_user_change", args=[user.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'name="username"')
        self.assertContains(response, 'name="email"')


class UserAdminPrivilegeTest(TestCase):
    """A non-superuser staff member with full user permissions must not be
    able to edit privileged accounts or grant privileges: setting an email
    marks it verified, which Google SSO auto-connect trusts."""

    def setUp(self):
        from django.contrib.auth.models import Permission

        self.staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        self.staff.user_permissions.set(
            Permission.objects.filter(content_type__app_label="accounts", content_type__model="user")
        )
        self.superuser = User.objects.create_superuser(email="root@example.com", password="x")
        self.regular = User.objects.create_user(email="regular@example.com", password="x")
        self.client.force_login(self.staff)

    def test_cannot_edit_superuser(self):
        url = reverse("admin:accounts_user_change", args=[self.superuser.pk])
        response = self.client.post(url, change_data(self.superuser, email="attacker@gmail.com"))
        self.superuser.refresh_from_db()
        self.assertEqual(self.superuser.email, "root@example.com")
        self.assertNotEqual(response.status_code, 302)

    def test_cannot_change_superuser_password(self):
        url = reverse("admin:auth_user_password_change", args=[self.superuser.pk])
        response = self.client.post(url, {"password1": STRONG_PASSWORD, "password2": STRONG_PASSWORD})
        self.assertEqual(response.status_code, 403)

    def test_cannot_grant_privileges(self):
        url = reverse("admin:accounts_user_change", args=[self.regular.pk])
        response = self.client.post(
            url, change_data(self.regular, is_staff="on", is_superuser="on") | EMPTY_INLINES
        )
        self.assertEqual(response.status_code, 302)
        self.regular.refresh_from_db()
        self.assertFalse(self.regular.is_staff)
        self.assertFalse(self.regular.is_superuser)

    def test_cannot_change_regular_user_email_but_can_edit_names(self):
        # An unverified address must stay unverified after a staff edit.
        EmailAddress.objects.create(user=self.regular, email="regular@example.com", verified=False, primary=True)
        url = reverse("admin:accounts_user_change", args=[self.regular.pk])
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            response = self.client.post(
                url, change_data(self.regular, email="fixed@example.com", first_name="Reg") | EMPTY_INLINES
            )
        self.assertEqual(response.status_code, 302)
        self.regular.refresh_from_db()
        self.assertEqual(self.regular.email, "regular@example.com")
        self.assertEqual(self.regular.first_name, "Reg")
        # A name-only edit is not an email change: no notice, no re-verify.
        self.assertEqual(callbacks, [])
        self.assertFalse(EmailAddress.objects.get(user=self.regular).verified)
        entry = AuditLog.objects.get(model_name="User", object_id=str(self.regular.pk), action="update")
        self.assertNotIn("email_change", entry.metadata)
        self.assertEqual(entry.metadata["changed_fields"], ["first_name"])

    def test_cannot_set_regular_user_password(self):
        url = reverse("admin:auth_user_password_change", args=[self.regular.pk])
        response = self.client.post(
            url, {"usable_password": "true", "password1": STRONG_PASSWORD, "password2": STRONG_PASSWORD}
        )
        self.assertEqual(response.status_code, 403)
        self.regular.refresh_from_db()
        self.assertFalse(self.regular.check_password(STRONG_PASSWORD))

    def test_cannot_grant_ownership_via_inline(self):
        tenant = Tenant.objects.create(name="Acme")
        url = reverse("admin:accounts_user_change", args=[self.regular.pk])
        self.client.post(url, change_data(self.regular) | EMPTY_INLINES | {
            "tenant_memberships-TOTAL_FORMS": "1",
            "tenant_memberships-0-tenant": str(tenant.pk),
            "tenant_memberships-0-is_owner": "on",
        })
        self.assertFalse(TenantMembership.objects.filter(user=self.regular).exists())

    def test_tenant_membership_admin_is_read_only(self):
        from django.contrib.auth.models import Permission

        self.staff.user_permissions.add(
            *Permission.objects.filter(content_type__app_label="tenants", content_type__model="tenantmembership")
        )
        self.assertEqual(self.client.get(reverse("admin:tenants_tenantmembership_add")).status_code, 403)

    def test_creates_user_without_password_and_unverified_email(self):
        # Staff can't set identity: even if a password is posted, the account
        # gets none, and the email stays unverified until "Forgot password".
        response = self.client.get(reverse("admin:accounts_user_add"))
        self.assertNotContains(response, 'name="password1"')
        response = self.client.post(
            reverse("admin:accounts_user_add"), {**creation_data(email="new@example.com"), **EMPTY_INLINES}
        )
        self.assertEqual(response.status_code, 302)
        user = User.objects.get(email="new@example.com")
        self.assertFalse(user.has_usable_password())
        self.assertFalse(EmailAddress.objects.get(user=user).verified)

    def test_cannot_add_identity_records_in_third_party_admins(self):
        from django.contrib.auth.models import Permission

        self.staff.user_permissions.add(*Permission.objects.filter(
            content_type__app_label__in=["account", "socialaccount", "otp_totp", "otp_static", "auth"],
        ))
        for name in (
            "account_emailaddress_add", "socialaccount_socialaccount_add",
            "otp_totp_totpdevice_add", "auth_group_add",
        ):
            self.assertEqual(self.client.get(reverse(f"admin:{name}")).status_code, 403, name)

    def test_can_delete_non_owner_user_but_not_owner(self):
        from django.contrib.auth.models import Permission

        self.staff.user_permissions.add(*Permission.objects.filter(
            content_type__app_label__in=["account", "tenants"],
        ))
        tenant = Tenant.objects.create(name="Acme")
        member = User.objects.create_user(email="member@example.com", password="x")
        TenantMembership.objects.create(user=member, tenant=tenant, is_owner=False)
        sync_primary_email_address(member)
        owner = User.objects.create_user(email="owner@example.com", password="x")
        TenantMembership.objects.create(user=owner, tenant=tenant, is_owner=True)

        url = reverse("admin:accounts_user_delete", args=[member.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 302)
        self.assertFalse(User.objects.filter(pk=member.pk).exists())

        url = reverse("admin:accounts_user_delete", args=[owner.pk])
        self.client.post(url, {"post": "yes"})
        self.assertTrue(User.objects.filter(pk=owner.pk).exists())

    def test_cannot_deactivate_owner_or_self(self):
        tenant = Tenant.objects.create(name="Acme")
        TenantMembership.objects.create(user=self.regular, tenant=tenant, is_owner=True)
        url = reverse("admin:accounts_user_change", args=[self.regular.pk])
        self.client.post(url, change_data(self.regular, is_active="") | EMPTY_INLINES | {
            "tenant_memberships-TOTAL_FORMS": "1", "tenant_memberships-INITIAL_FORMS": "1",
            "tenant_memberships-0-id": str(TenantMembership.objects.get(user=self.regular).pk),
            "tenant_memberships-0-user": str(self.regular.pk),
            "tenant_memberships-0-tenant": str(tenant.pk), "tenant_memberships-0-is_owner": "on",
        })
        self.regular.refresh_from_db()
        self.assertTrue(self.regular.is_active)
        url = reverse("admin:accounts_user_change", args=[self.staff.pk])
        self.client.post(url, change_data(self.staff, is_active="") | EMPTY_INLINES)
        self.staff.refresh_from_db()
        self.assertTrue(self.staff.is_active)
        self.assertEqual(
            self.client.post(reverse("admin:accounts_user_delete", args=[self.staff.pk]), {"post": "yes"}).status_code,
            403,
        )

    def test_can_edit_own_name_but_not_own_email(self):
        url = reverse("admin:accounts_user_change", args=[self.staff.pk])
        response = self.client.post(
            url, change_data(self.staff, first_name="Me", email="me2@example.com") | EMPTY_INLINES
        )
        self.assertEqual(response.status_code, 302)
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.first_name, "Me")
        self.assertEqual(self.staff.email, "staff@example.com")
        self.assertFalse(self.staff.is_superuser)

    def test_change_page_has_no_password_link(self):
        response = self.client.get(reverse("admin:accounts_user_change", args=[self.regular.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertNotContains(response, "../password/")


@override_settings(EMAIL_SEND_ASYNC=False)
class UserAdminEmailChangeTest(TestCase):
    def setUp(self):
        from django.core import mail

        self.mail = mail
        self.admin_user = User.objects.create_superuser(email="root@example.com", password="x")
        self.client.force_login(self.admin_user)
        self.user = User.objects.create_user(email="old@example.com", password="x")
        sync_primary_email_address(self.user)
        self.url = reverse("admin:accounts_user_change", args=[self.user.pk])

    def test_email_change_notifies_previous_address_and_audits_both_values(self):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            response = self.client.post(self.url, change_data(self.user, email="new@example.com") | EMPTY_INLINES)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(len(callbacks), 1)  # sent only after commit
        notices = [m for m in self.mail.outbox if m.to == ["old@example.com"]]
        self.assertEqual(len(notices), 1)
        # The new address is not disclosed to the previous holder.
        self.assertNotIn("new@example.com", notices[0].body)
        entry = AuditLog.objects.get(model_name="User", object_id=str(self.user.pk), action="update")
        self.assertEqual(entry.metadata["email_change"], {"from": "old@example.com", "to": "new@example.com"})

    def test_case_only_edit_is_not_an_email_change(self):
        # Leave an extra row that a (wrong) re-sync would delete.
        EmailAddress.objects.create(user=self.user, email="alias@example.com", verified=False, primary=False)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(self.url, change_data(self.user, email="OLD@example.com") | EMPTY_INLINES)
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.mail.outbox, [])
        self.assertEqual(EmailAddress.objects.filter(user=self.user).count(), 2)
        # Nothing actually changed, so no audit row at all.
        self.assertFalse(AuditLog.objects.filter(model_name="User", object_id=str(self.user.pk)).exists())

    def test_password_change_is_audited(self):
        url = reverse("admin:auth_user_password_change", args=[self.user.pk])
        response = self.client.post(
            url, {"usable_password": "true", "password1": STRONG_PASSWORD, "password2": STRONG_PASSWORD}
        )
        self.assertEqual(response.status_code, 302)
        entry = AuditLog.objects.get(model_name="User", object_id=str(self.user.pk), action="update")
        self.assertEqual(entry.metadata, {"source": "admin", "changed_fields": ["password"]})
        self.assertNotIn(STRONG_PASSWORD, str(entry.metadata))


class UserAdminWorkspaceAndAuditTest(TestCase):
    def setUp(self):
        self.admin_user = User.objects.create_superuser(email="root@example.com", password="x")
        self.client.force_login(self.admin_user)
        self.tenant = Tenant.objects.create(name="Botlya")
        self.workspace = Workspace.objects.get(tenant=self.tenant)

    def _add_owner(self, **extra):
        data = {
            **creation_data(email="owner@botlya.com"),
            **EMPTY_INLINES,
            "tenant_memberships-TOTAL_FORMS": "1",
            "tenant_memberships-0-tenant": str(self.tenant.pk),
            "tenant_memberships-0-is_owner": "on",
            **extra,
        }
        response = self.client.post(reverse("admin:accounts_user_add"), data)
        self.assertEqual(response.status_code, 302)
        return User.objects.get(email="owner@botlya.com")

    def test_owner_without_workspace_gets_default_workspace_end_to_end(self):
        owner = self._add_owner()
        self.assertEqual(owner.active_workspace, self.workspace)
        # One audit row for the whole save, including the workspace default.
        entry = AuditLog.objects.get(model_name="User", object_id=str(owner.pk))
        self.assertEqual(entry.action, "create")
        self.assertIn("active_workspace", entry.metadata["changed_fields"])
        self.assertEqual(entry.metadata["active_workspace_reason"], "default")
        self.client.logout()
        res = self.client.post(
            "/api/auth/login/",
            {"email": "owner@botlya.com", "password": STRONG_PASSWORD},
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        me = self.client.get("/api/auth/me/").json()
        self.assertEqual(me["active_workspace_id"], str(self.workspace.pk))

    def test_me_assigns_owner_workspace_when_active_workspace_is_empty(self):
        owner = self._add_owner()
        User.objects.filter(pk=owner.pk).update(active_workspace=None)
        self.client.force_login(owner)
        me = self.client.get("/api/auth/me/").json()
        self.assertEqual(me["active_workspace_id"], str(self.workspace.pk))

    def test_me_assigns_member_workspace(self):
        member = User.objects.create_user(email="member@botlya.com", password="x")
        from tenants.models import WorkspaceMembership

        WorkspaceMembership.objects.create(user=member, workspace=self.workspace, role="editor")
        self.client.force_login(member)
        me = self.client.get("/api/auth/me/").json()
        self.assertEqual(me["active_workspace_id"], str(self.workspace.pk))

    def test_inline_update_and_delete_are_audited(self):
        owner = self._add_owner()
        membership = TenantMembership.objects.get(user=owner, tenant=self.tenant)
        url = reverse("admin:accounts_user_change", args=[owner.pk])
        inline = {
            **EMPTY_INLINES,
            "tenant_memberships-TOTAL_FORMS": "1",
            "tenant_memberships-INITIAL_FORMS": "1",
            "tenant_memberships-0-id": str(membership.pk),
            "tenant_memberships-0-user": str(owner.pk),
            "tenant_memberships-0-tenant": str(self.tenant.pk),
        }
        # Un-tick is_owner -> update.
        self.client.post(url, change_data(owner) | inline)
        self.assertTrue(
            AuditLog.objects.filter(
                model_name="TenantMembership", action="update", metadata__changed_fields=["is_owner"]
            ).exists()
        )
        # Delete the row.
        owner.refresh_from_db()
        self.client.post(url, change_data(owner) | inline | {"tenant_memberships-0-DELETE": "on"})
        self.assertFalse(TenantMembership.objects.filter(pk=membership.pk).exists())
        self.assertTrue(
            AuditLog.objects.filter(
                model_name="TenantMembership", action="delete", object_id=str(membership.pk)
            ).exists()
        )

    def test_change_can_leave_active_workspace_empty(self):
        owner = self._add_owner()
        url = reverse("admin:accounts_user_change", args=[owner.pk])
        membership = TenantMembership.objects.get(user=owner)
        inline = {
            **EMPTY_INLINES,
            "tenant_memberships-TOTAL_FORMS": "1",
            "tenant_memberships-INITIAL_FORMS": "1",
            "tenant_memberships-0-id": str(membership.pk),
            "tenant_memberships-0-user": str(owner.pk),
            "tenant_memberships-0-tenant": str(self.tenant.pk),
            "tenant_memberships-0-is_owner": "on",
        }
        response = self.client.post(url, change_data(owner, active_workspace="") | inline)
        self.assertEqual(response.status_code, 302)
        owner.refresh_from_db()
        self.assertIsNone(owner.active_workspace)

    def test_bulk_delete_audits_user_and_cascaded_memberships(self):
        owner = self._add_owner()
        membership = TenantMembership.objects.get(user=owner)
        response = self.client.post(
            reverse("admin:accounts_user_changelist"),
            {"action": "delete_selected", "_selected_action": [str(owner.pk)], "post": "yes"},
        )
        self.assertEqual(response.status_code, 302)
        self.assertFalse(User.objects.filter(pk=owner.pk).exists())
        deleted = set(AuditLog.objects.filter(action="delete").values_list("model_name", "object_id"))
        self.assertIn(("User", str(owner.pk)), deleted)
        self.assertIn(("TenantMembership", str(membership.pk)), deleted)


class AuditLogUserPayloadTest(TestCase):
    def test_includes_trimmed_names(self):
        from api.serializers import AuditLogSerializer

        user = User.objects.create_user(
            email="ada@example.com", password="x", first_name=" Ada ", last_name="", username="  "
        )
        entry = AuditLog.objects.create(user=user, action="update", model_name="User", object_id=str(user.pk))
        payload = AuditLogSerializer(entry).data["user"]
        self.assertEqual(payload["first_name"], "Ada")
        self.assertIsNone(payload["last_name"])
        self.assertIsNone(payload["username"])
        self.assertEqual(payload["email"], "ada@example.com")


class ThirdPartyIdentityRevocationTest(TestCase):
    """Identity records are superuser-only, revoking included: plain staff
    can't reset anyone's 2FA, but can still delete a regular user (whose
    identity rows cascade)."""

    def setUp(self):
        from django.contrib.auth.models import Permission

        self.staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        self.staff.user_permissions.set(Permission.objects.filter(
            content_type__app_label__in=["accounts", "otp_totp", "account", "socialaccount"],
        ))
        self.client.force_login(self.staff)

    def _device(self, user):
        from django_otp.plugins.otp_totp.models import TOTPDevice

        return TOTPDevice.objects.create(user=user, name="phone", confirmed=True)

    def test_cannot_delete_superusers_2fa_device(self):
        from django_otp.plugins.otp_totp.models import TOTPDevice

        root = User.objects.create_superuser(email="root@example.com", password="x")
        device = self._device(root)
        url = reverse("admin:otp_totp_totpdevice_delete", args=[device.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 403)
        self.assertTrue(TOTPDevice.objects.filter(pk=device.pk).exists())

    def test_cannot_reset_regular_users_2fa(self):
        from django_otp.plugins.otp_totp.models import TOTPDevice

        regular = User.objects.create_user(email="regular@example.com", password="x")
        device = self._device(regular)
        url = reverse("admin:otp_totp_totpdevice_delete", args=[device.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 403)
        self.assertTrue(TOTPDevice.objects.filter(pk=device.pk).exists())

    def test_cannot_delete_regular_users_email_address(self):
        from allauth.account.models import EmailAddress

        regular = User.objects.create_user(email="regular@example.com", password="x")
        sync_primary_email_address(regular)
        address = EmailAddress.objects.get(user=regular)
        url = reverse("admin:account_emailaddress_delete", args=[address.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 403)
        self.assertTrue(EmailAddress.objects.filter(pk=address.pk).exists())

    def test_superuser_can_reset_2fa_and_it_is_audited(self):
        from django_otp.plugins.otp_totp.models import TOTPDevice

        root = User.objects.create_superuser(email="root@example.com", password="x")
        regular = User.objects.create_user(email="regular@example.com", password="x")
        device = self._device(regular)
        self.client.force_login(root)
        url = reverse("admin:otp_totp_totpdevice_delete", args=[device.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 302)
        self.assertFalse(TOTPDevice.objects.filter(pk=device.pk).exists())
        self.assertTrue(
            AuditLog.objects.filter(model_name="TOTPDevice", action="delete", metadata__source="admin").exists()
        )

    def test_staff_can_still_delete_a_regular_user_with_identity_rows(self):
        from allauth.socialaccount.models import SocialAccount
        from django_otp.plugins.otp_totp.models import TOTPDevice

        regular = User.objects.create_user(email="regular@example.com", password="x")
        sync_primary_email_address(regular)
        SocialAccount.objects.create(user=regular, provider="google", uid="7")
        self._device(regular)
        url = reverse("admin:accounts_user_delete", args=[regular.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 302)
        self.assertFalse(User.objects.filter(pk=regular.pk).exists())
        self.assertFalse(TOTPDevice.objects.filter(user_id=regular.pk).exists())

    def test_staff_can_bulk_delete_regular_users_with_identity_rows(self):
        regular = User.objects.create_user(email="regular@example.com", password="x")
        sync_primary_email_address(regular)
        self._device(regular)
        response = self.client.post(
            reverse("admin:accounts_user_changelist"),
            {"action": "delete_selected", "_selected_action": [str(regular.pk)], "post": "yes"},
        )
        self.assertEqual(response.status_code, 302)
        self.assertFalse(User.objects.filter(pk=regular.pk).exists())


class WorkspaceMembershipAdminAuditTest(TestCase):
    def test_role_change_is_audited(self):
        from tenants.models import WorkspaceMembership

        root = User.objects.create_superuser(email="root@example.com", password="x")
        self.client.force_login(root)
        tenant = Tenant.objects.create(name="Acme")
        workspace = Workspace.objects.get(tenant=tenant)
        member = User.objects.create_user(email="m@example.com", password="x")
        wm = WorkspaceMembership.objects.create(user=member, workspace=workspace, role="viewer")
        url = reverse("admin:tenants_workspacemembership_change", args=[wm.pk])
        response = self.client.post(url, {"user": str(member.pk), "workspace": str(workspace.pk), "role": "editor"})
        self.assertEqual(response.status_code, 302)
        entry = AuditLog.objects.get(model_name="WorkspaceMembership", action="update")
        self.assertEqual(entry.metadata["changed_fields"], ["role"])


class AdminEmailChangeRevokesLinksTest(TestCase):
    def test_google_links_and_sessions_are_revoked(self):
        from allauth.socialaccount.models import SocialAccount
        from django.contrib.sessions.models import Session

        from user_sessions.models import UserSession

        root = User.objects.create_superuser(email="root@example.com", password="x")
        user = User.objects.create_user(email="old@example.com", password="x")
        SocialAccount.objects.create(user=user, provider="google", uid="123")
        other = self.client_class()
        other.force_login(user)
        key = other.session.session_key
        UserSession.objects.get_or_create(user=user, session_key=key)
        self.client.force_login(root)
        url = reverse("admin:accounts_user_change", args=[user.pk])
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(url, change_data(user, email="new@example.com") | EMPTY_INLINES)
        self.assertFalse(SocialAccount.objects.filter(user=user).exists())
        self.assertFalse(Session.objects.filter(session_key=key).exists())
        entry = AuditLog.objects.get(model_name="User", object_id=str(user.pk), action="update")
        self.assertEqual(entry.metadata["revoked"]["social_accounts"], 1)


    def test_other_users_sessions_all_end(self):
        from django.contrib.sessions.models import Session

        from user_sessions.models import UserSession

        root = User.objects.create_superuser(email="root@example.com", password="x")
        user = User.objects.create_user(email="old@example.com", password="x")
        keys = []
        for _ in range(2):
            other = self.client_class()
            other.force_login(user)
            keys.append(other.session.session_key)
            UserSession.objects.get_or_create(user=user, session_key=keys[-1])
        self.client.force_login(root)
        url = reverse("admin:accounts_user_change", args=[user.pk])
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post(url, change_data(user, email="new@example.com") | EMPTY_INLINES)
        self.assertFalse(Session.objects.filter(session_key__in=keys).exists())
        self.assertFalse(UserSession.objects.filter(user=user).exists())

    def test_superuser_changing_own_email_keeps_current_session(self):
        from user_sessions.models import UserSession

        root = User.objects.create_superuser(email="root@example.com", password="x")
        self.client.force_login(root)
        key = self.client.session.session_key
        UserSession.objects.get_or_create(user=root, session_key=key)
        url = reverse("admin:accounts_user_change", args=[root.pk])
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(url, change_data(root, email="boss@example.com") | EMPTY_INLINES)
        self.assertEqual(response.status_code, 302)
        root.refresh_from_db()
        self.assertEqual(root.email, "boss@example.com")
        self.assertTrue(UserSession.objects.filter(user=root, session_key=key).exists())
        self.assertEqual(self.client.get(reverse("admin:index")).status_code, 200)


class MembershipAdminProtectsPlatformAccountsTest(TestCase):
    def test_staff_cannot_edit_or_delete_a_superusers_workspace_membership(self):
        from django.contrib.auth.models import Permission

        from tenants.models import WorkspaceMembership

        staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        staff.user_permissions.set(Permission.objects.filter(content_type__app_label="tenants"))
        root = User.objects.create_superuser(email="root@example.com", password="x")
        workspace = Workspace.objects.get(tenant=Tenant.objects.create(name="Acme"))
        wm = WorkspaceMembership.objects.create(user=root, workspace=workspace, role="admin")
        self.client.force_login(staff)
        url = reverse("admin:tenants_workspacemembership_delete", args=[wm.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 403)
        self.assertTrue(WorkspaceMembership.objects.filter(pk=wm.pk).exists())


class CascadedIdentityAuditTest(TestCase):
    def test_user_delete_audits_identity_rows(self):
        from allauth.socialaccount.models import SocialAccount

        root = User.objects.create_superuser(email="root@example.com", password="x")
        user = User.objects.create_user(email="gone@example.com", password="x")
        sync_primary_email_address(user)
        SocialAccount.objects.create(user=user, provider="google", uid="9")
        self.client.force_login(root)
        self.client.post(reverse("admin:accounts_user_delete", args=[user.pk]), {"post": "yes"})
        models = set(AuditLog.objects.filter(action="delete").values_list("model_name", flat=True))
        self.assertTrue({"User", "EmailAddress", "SocialAccount"} <= models)


class OTPAdminSiteTest(TestCase):
    """With ADMIN_REQUIRE_2FA the admin needs a session verified with TOTP."""

    def setUp(self):
        from django.contrib import admin
        from django_otp.admin import OTPAdminSite

        self._original = admin.site.__class__
        admin.site.__class__ = OTPAdminSite
        self.addCleanup(setattr, admin.site, "__class__", self._original)
        self.root = User.objects.create_superuser(email="root@example.com", password="x")

    def test_unverified_superuser_is_sent_to_login(self):
        self.client.force_login(self.root)
        response = self.client.get(reverse("admin:index"))
        self.assertEqual(response.status_code, 302)
        self.assertIn(reverse("admin:login"), response["Location"])

    def test_verified_superuser_gets_in(self):
        from django_otp.plugins.otp_totp.models import TOTPDevice

        device = TOTPDevice.objects.create(user=self.root, name="phone", confirmed=True)
        self.client.force_login(self.root)
        session = self.client.session
        session["otp_device_id"] = device.persistent_id
        session.save()
        self.assertEqual(self.client.get(reverse("admin:index")).status_code, 200)


class MePayloadDropsDeadWorkspaceTest(TestCase):
    def test_soft_deleted_active_workspace_is_reassigned(self):
        tenant = Tenant.objects.create(name="Acme")
        first = Workspace.objects.get(tenant=tenant)
        second = Workspace.objects.create(tenant=tenant, name="Second")
        owner = User.objects.create_user(email="o@example.com", password="x")
        TenantMembership.objects.create(user=owner, tenant=tenant, is_owner=True)
        User.objects.filter(pk=owner.pk).update(active_workspace=first)
        first.soft_delete()
        self.client.force_login(owner)
        me = self.client.get("/api/auth/me/").json()
        self.assertEqual(me["active_workspace_id"], str(second.pk))


class MembershipAdminPlatformAccountGapsTest(TestCase):
    def setUp(self):
        from django.contrib.auth.models import Permission

        self.staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        self.staff.user_permissions.set(Permission.objects.filter(content_type__app_label="tenants"))
        self.root = User.objects.create_superuser(email="root@example.com", password="x")
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = Workspace.objects.get(tenant=self.tenant)
        self.client.force_login(self.staff)

    def test_cannot_delete_superusers_non_owner_tenant_membership(self):
        tm = TenantMembership.objects.create(user=self.root, tenant=self.tenant, is_owner=False)
        url = reverse("admin:tenants_tenantmembership_delete", args=[tm.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 403)
        self.assertTrue(TenantMembership.objects.filter(pk=tm.pk).exists())

    def test_cannot_add_workspace_membership_for_a_platform_account(self):
        from tenants.models import WorkspaceMembership

        url = reverse("admin:tenants_workspacemembership_add")
        self.client.post(url, {"user": str(self.root.pk), "workspace": str(self.workspace.pk), "role": "viewer"})
        self.assertFalse(WorkspaceMembership.objects.filter(user=self.root).exists())

    def test_social_token_owner_is_resolved(self):
        from types import SimpleNamespace

        from core.admin_mixins import _owned_by_other_platform_account

        token = SimpleNamespace(account=SimpleNamespace(user=self.root))
        request = SimpleNamespace(user=self.staff)
        self.assertTrue(_owned_by_other_platform_account(request, token))


class TenantMembershipRemovalDropsWorkspaceAccessTest(TestCase):
    """Removing a user from a tenant in the admin also removes their
    workspace memberships there and clears an active workspace in it."""

    def setUp(self):
        from tenants.models import WorkspaceMembership

        self.root = User.objects.create_superuser(email="root@example.com", password="x")
        self.client.force_login(self.root)
        self.tenant = Tenant.objects.create(name="Acme")
        self.other = Tenant.objects.create(name="Other")
        self.workspace = Workspace.objects.create(tenant=self.tenant, name="Acme main")
        self.other_workspace = Workspace.objects.create(tenant=self.other, name="Other main")
        self.user = User.objects.create_user(email="member@example.com", password="x")
        self.tm = TenantMembership.objects.create(user=self.user, tenant=self.tenant)
        TenantMembership.objects.create(user=self.user, tenant=self.other)
        WorkspaceMembership.objects.create(user=self.user, workspace=self.workspace, role="editor")
        WorkspaceMembership.objects.create(user=self.user, workspace=self.other_workspace, role="editor")
        self.user.active_workspace = self.workspace
        self.user.save(update_fields=["active_workspace"])

    def _assert_dropped(self):
        from tenants.models import WorkspaceMembership

        self.assertFalse(WorkspaceMembership.objects.filter(user=self.user, workspace=self.workspace).exists())
        self.assertTrue(WorkspaceMembership.objects.filter(user=self.user, workspace=self.other_workspace).exists())
        self.user.refresh_from_db()
        self.assertNotEqual(self.user.active_workspace_id, self.workspace.pk)
        self.assertTrue(
            AuditLog.objects.filter(
                model_name="WorkspaceMembership", action="delete", metadata__reason="tenant_membership_removed",
            ).exists()
        )

    def test_delete_view(self):
        url = reverse("admin:tenants_tenantmembership_delete", args=[self.tm.pk])
        self.assertEqual(self.client.post(url, {"post": "yes"}).status_code, 302)
        self._assert_dropped()

    def test_bulk_delete(self):
        response = self.client.post(
            reverse("admin:tenants_tenantmembership_changelist"),
            {"action": "delete_selected", "_selected_action": [str(self.tm.pk)], "post": "yes"},
        )
        self.assertEqual(response.status_code, 302)
        self._assert_dropped()

    def test_user_inline_delete(self):
        from tenants.models import WorkspaceMembership

        other_tm = TenantMembership.objects.get(user=self.user, tenant=self.other)
        other_wm = WorkspaceMembership.objects.get(user=self.user, workspace=self.other_workspace)
        url = reverse("admin:accounts_user_change", args=[self.user.pk])
        response = self.client.post(url, change_data(self.user) | {
            "tenant_memberships-TOTAL_FORMS": "2", "tenant_memberships-INITIAL_FORMS": "2",
            "tenant_memberships-0-id": str(self.tm.pk),
            "tenant_memberships-0-user": str(self.user.pk),
            "tenant_memberships-0-tenant": str(self.tenant.pk),
            "tenant_memberships-0-DELETE": "on",
            "tenant_memberships-1-id": str(other_tm.pk),
            "tenant_memberships-1-user": str(self.user.pk),
            "tenant_memberships-1-tenant": str(self.other.pk),
            "memberships-TOTAL_FORMS": "1", "memberships-INITIAL_FORMS": "1",
            "memberships-0-id": str(other_wm.pk),
            "memberships-0-user": str(self.user.pk),
            "memberships-0-workspace": str(self.other_workspace.pk),
            "memberships-0-role": "editor",
        })
        self.assertEqual(response.status_code, 302, getattr(response, "context", None) and response.context.get("errors"))
        self.assertFalse(TenantMembership.objects.filter(pk=self.tm.pk).exists())
        self._assert_dropped()


class IdentityAdminReadOnlyStaffTest(TestCase):
    """Plain staff with view permissions get no custom write actions and
    never see secrets (confirmation keys, the Google app secret)."""

    def setUp(self):
        from django.contrib.auth.models import Permission

        self.staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        self.staff.user_permissions.set(Permission.objects.filter(
            content_type__app_label__in=["account", "socialaccount"], codename__startswith="view_",
        ))
        self.regular = User.objects.create_user(email="regular@example.com", password="x")
        self.address = EmailAddress.objects.create(
            user=self.regular, email="pending@example.com", verified=False, primary=False,
        )
        self.client.force_login(self.staff)

    def test_no_make_verified_action(self):
        url = reverse("admin:account_emailaddress_changelist")
        res = self.client.get(url)
        self.assertEqual(res.status_code, 200)
        self.assertNotContains(res, "make_verified")
        self.client.post(url, {"action": "make_verified", "_selected_action": [str(self.address.pk)]})
        self.address.refresh_from_db()
        self.assertFalse(self.address.verified)

    def _confirmation(self):
        from allauth.account.models import EmailConfirmation

        return EmailConfirmation.create(self.address)

    def test_staff_never_sees_confirmation_key(self):
        confirmation = self._confirmation()
        change = self.client.get(reverse("admin:account_emailconfirmation_change", args=[confirmation.pk]))
        self.assertEqual(change.status_code, 200)
        self.assertNotContains(change, confirmation.key)
        changelist = self.client.get(reverse("admin:account_emailconfirmation_changelist"))
        self.assertEqual(changelist.status_code, 200)
        self.assertContains(changelist, "pending@example.com")
        self.assertNotContains(changelist, confirmation.key)

    def test_superuser_sees_confirmation_key(self):
        confirmation = self._confirmation()
        self.client.force_login(User.objects.create_superuser(email="root@example.com", password="x"))
        change = self.client.get(reverse("admin:account_emailconfirmation_change", args=[confirmation.pk]))
        self.assertContains(change, confirmation.key)

    def test_staff_never_sees_social_app_secret(self):
        from allauth.socialaccount.models import SocialApp

        app = SocialApp.objects.create(provider="google", name="Google", client_id="cid", secret="s3cr3t-value-xyz")
        res = self.client.get(reverse("admin:socialaccount_socialapp_change", args=[app.pk]))
        self.assertEqual(res.status_code, 200)
        self.assertContains(res, "cid")
        self.assertNotContains(res, "s3cr3t-value-xyz")


class UserDeleteCascadedCountsTest(TestCase):
    def test_nested_rows_are_counts_and_codes_never_logged(self):
        from django_otp.plugins.otp_static.models import StaticDevice, StaticToken

        from user_sessions.models import UserSession

        root = User.objects.create_superuser(email="root@example.com", password="x")
        user = User.objects.create_user(email="gone@example.com", password="x")
        device = StaticDevice.objects.create(user=user, name="recovery", confirmed=True)
        codes = ["RCODEAAAA1", "RCODEBBBB2", "RCODECCCC3"]
        for code in codes:
            StaticToken.objects.create(device=device, token=code)
        UserSession.objects.create(user=user, session_key="k" * 32)
        UserSession.objects.create(user=user, session_key="j" * 32)
        self.client.force_login(root)
        res = self.client.post(reverse("admin:accounts_user_delete", args=[user.pk]), {"post": "yes"})
        self.assertEqual(res.status_code, 302)
        entry = AuditLog.objects.get(model_name="User", object_id=str(user.pk), action="delete")
        self.assertEqual(entry.metadata["cascaded_counts"], {"StaticToken": 3, "UserSession": 2})
        dump = str(list(AuditLog.objects.values()))
        for code in codes:
            self.assertNotIn(code, dump)


class UserDeleteCascadedCountsAllRelationsTest(TestCase):
    """`_count` reads the prefetch cache on bulk delete and a COUNT query on
    a single delete; both write the same `cascaded_counts`."""

    def setUp(self):
        self.root = User.objects.create_superuser(email="root@example.com", password="x")
        self.client.force_login(self.root)

    def _user_with_nested_rows(self, email):
        from allauth.account.models import EmailConfirmation
        from allauth.socialaccount.models import SocialAccount, SocialApp, SocialToken
        from django_otp.plugins.otp_static.models import StaticDevice, StaticToken

        from user_sessions.models import UserSession

        user = User.objects.create_user(email=email, password="x")
        sync_primary_email_address(user)
        address = EmailAddress.objects.get(user=user)
        EmailConfirmation.create(address)
        app, _ = SocialApp.objects.get_or_create(provider="google", name="Google", client_id="cid", secret="s")
        account = SocialAccount.objects.create(user=user, provider="google", uid=email)
        SocialToken.objects.create(app=app, account=account, token="secret-token")
        static = StaticDevice.objects.create(user=user, name="recovery", confirmed=True)
        StaticToken.objects.create(device=static, token="RCODEAAAA1")
        for prefix in "ab":
            UserSession.objects.create(user=user, session_key=prefix + user.pk.hex[1:])
        return user

    EXPECTED = {"EmailConfirmation": 1, "SocialToken": 1, "StaticToken": 1, "UserSession": 2}

    def _counts(self, user):
        return AuditLog.objects.get(model_name="User", object_id=str(user.pk), action="delete").metadata["cascaded_counts"]

    def test_single_delete(self):
        user = self._user_with_nested_rows("one@example.com")
        res = self.client.post(reverse("admin:accounts_user_delete", args=[user.pk]), {"post": "yes"})
        self.assertEqual(res.status_code, 302)
        self.assertEqual(self._counts(user), self.EXPECTED)

    def test_bulk_delete(self):
        users = [self._user_with_nested_rows(f"u{i}@example.com") for i in range(2)]
        res = self.client.post(reverse("admin:accounts_user_changelist"), {
            "action": "delete_selected", "_selected_action": [str(u.pk) for u in users], "post": "yes",
        })
        self.assertEqual(res.status_code, 302)
        for user in users:
            self.assertEqual(self._counts(user), self.EXPECTED)
        self.assertNotIn("secret-token", str(list(AuditLog.objects.values())))
