from django.test import TestCase
from django.urls import reverse

from accounts.forms import UserAdminCreationForm
from accounts.models import User

STRONG_PASSWORD = "Xk9!pQ2#vLm7"


class UserAdminCreationFormTest(TestCase):
    """The admin "Add user" form must be keyed on email — the auth
    identifier (`USERNAME_FIELD = "email"`) — not Django's stock username."""

    def _form(self, **overrides):
        data = {
            "email": "ada@example.com",
            "first_name": "",
            "last_name": "",
            "usable_password": "true",
            "password1": STRONG_PASSWORD,
            "password2": STRONG_PASSWORD,
        }
        data.update(overrides)
        return UserAdminCreationForm(data=data)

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

    def test_normalizes_email(self):
        form = self._form(email="  Ada@Example.COM ")
        self.assertTrue(form.is_valid(), form.errors)
        self.assertEqual(form.cleaned_data["email"], "ada@example.com")

    def test_rejects_case_insensitive_duplicate_email(self):
        User.objects.create_user(email="ada@example.com", password="x")
        form = self._form(email="ADA@example.com")
        self.assertFalse(form.is_valid())
        self.assertIn("email", form.errors)

    def test_save_persists_real_email_and_password(self):
        form = self._form(first_name="Ada", last_name="Lovelace")
        self.assertTrue(form.is_valid(), form.errors)
        user = form.save()
        self.assertEqual(user.email, "ada@example.com")
        self.assertEqual(user.first_name, "Ada")
        self.assertEqual(user.last_name, "Lovelace")
        self.assertTrue(user.check_password(STRONG_PASSWORD))


class UserAdminViewsTest(TestCase):
    def setUp(self):
        self.admin_user = User.objects.create_superuser(
            email="root@example.com", password="x"
        )
        self.client.force_login(self.admin_user)
        self.add_url = reverse("admin:accounts_user_add")

    def test_add_page_renders_email_not_username(self):
        response = self.client.get(self.add_url)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'name="email"')
        self.assertContains(response, 'name="first_name"')
        self.assertNotContains(response, 'name="username"')

    def test_add_view_creates_user_with_real_email(self):
        response = self.client.post(
            self.add_url,
            {
                "email": "Owner@Botlya.com",
                "first_name": "Alex",
                "last_name": "M",
                "usable_password": "true",
                "password1": STRONG_PASSWORD,
                "password2": STRONG_PASSWORD,
                # Empty inline management forms (TenantMembership /
                # WorkspaceMembership inlines are rendered on the add page).
                "tenant_memberships-TOTAL_FORMS": "0",
                "tenant_memberships-INITIAL_FORMS": "0",
                "memberships-TOTAL_FORMS": "0",
                "memberships-INITIAL_FORMS": "0",
            },
        )
        self.assertEqual(response.status_code, 302)
        user = User.objects.get(email="owner@botlya.com")
        self.assertNotIn("@test.invalid", user.email)
        self.assertEqual(user.first_name, "Alex")
        self.assertTrue(user.check_password(STRONG_PASSWORD))

    def test_change_page_still_shows_username(self):
        user = User.objects.create_user(email="ada@example.com", password="x")
        response = self.client.get(reverse("admin:accounts_user_change", args=[user.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'name="username"')
        self.assertContains(response, 'name="email"')
