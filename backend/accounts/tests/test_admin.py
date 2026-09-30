from allauth.account.models import EmailAddress
from django.contrib import admin
from django.forms.models import model_to_dict
from django.test import RequestFactory, TestCase
from django.urls import reverse

from accounts.admin import UserAdmin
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
            data[name] = value.replace(microsecond=0).isoformat()
        else:
            data[name] = value
        # Fields with a callable default (e.g. `date_joined`) render a hidden
        # `initial-<name>` input that `has_changed` compares against.
        if form.fields[name].show_hidden_initial:
            data[f"initial-{name}"] = data[name]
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
        form = UserAdminChangeForm(instance=user, data=change_data(user, email="new@example.com"))
        self.assertTrue(form.is_valid(), form.errors)
        request = RequestFactory().post("/")
        request.user = self.admin_user
        UserAdmin(User, admin.site).save_model(request, form.save(commit=False), form, change=True)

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
