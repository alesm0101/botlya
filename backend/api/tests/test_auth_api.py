from unittest.mock import patch

from axes.utils import reset as axes_reset

from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from core.tests.factories import create_user_with_membership
from tenants.models import Tenant


class AuthAPITest(TestCase):
    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme Corp")
        workspace = self.tenant.tenants_workspace_set.first()
        self.user = create_user_with_membership(
            workspace=workspace, role="admin",
            username="test@example.com",
            email="test@example.com",
            password="testpass123",
            first_name="John",
            last_name="Doe",
            tenant=self.tenant,
        )

    def _login_via_api(self):
        self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })

    def test_login_success(self):
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["email"], "test@example.com")
        self.assertEqual(response.data["first_name"], "John")

    def test_login_wrong_password(self):
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "wrongpass",
        })
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertIn("Invalid", response.data["detail"])

    def test_login_nonexistent_email(self):
        response = self.client.post("/api/auth/login/", {
            "email": "nobody@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_login_missing_fields(self):
        response = self.client.post("/api/auth/login/", {})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_me_authenticated(self):
        self._login_via_api()
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["email"], "test@example.com")
        self.assertEqual(response.data["role"], "admin")

    def test_me_payload_includes_public_id(self):
        self._login_via_api()
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("public_id", response.data)
        self.assertRegex(response.data["public_id"], r"^BTL-[A-Z2-9]{6}$")
        self.assertEqual(response.data["public_id"], self.user.public_id)

    def test_login_payload_includes_public_id(self):
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("public_id", response.data)
        self.assertEqual(response.data["public_id"], self.user.public_id)

    def test_me_payload_includes_date_joined_and_last_login(self):
        # date_joined comes from AbstractUser, set at create time.
        # last_login becomes non-null after the first successful login.
        self._login_via_api()
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIn("date_joined", res.data)
        self.assertIsNotNone(res.data["date_joined"])
        self.assertIn("last_login", res.data)
        self.assertIsNotNone(res.data["last_login"])  # we just logged in

    def test_me_payload_includes_theme_with_default_light(self):
        self._login_via_api()
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        # New users default to `light`; `dark` / `system` are explicit
        # opt-ins from /settings. See accounts.User.theme default.
        self.assertEqual(res.data["theme"], "light")

    def test_update_theme_persists(self):
        self._login_via_api()
        res = self.client.patch("/api/auth/theme/", {"theme": "dark"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["theme"], "dark")
        self.user.refresh_from_db()
        self.assertEqual(self.user.theme, "dark")
        # Subsequent /me reflects the change.
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.data["theme"], "dark")

    def test_update_theme_rejects_unknown_value(self):
        self._login_via_api()
        res = self.client.patch("/api/auth/theme/", {"theme": "midnight"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("theme", res.data)

    def test_update_theme_requires_auth(self):
        res = self.client.patch("/api/auth/theme/", {"theme": "dark"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_me_unauthenticated(self):
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_logout(self):
        self._login_via_api()
        response = self.client.post("/api/auth/logout/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.get("/api/auth/me/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_csrf_endpoint(self):
        response = self.client.get("/api/auth/csrf/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("csrfToken", response.data)

    def test_brute_force_lockout(self):
        """After 5 failed attempts, the account is locked out."""
        for i in range(5):
            response = self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })
            self.assertIn(
                response.status_code,
                [status.HTTP_401_UNAUTHORIZED, 429],
                f"Attempt {i+1} unexpected status {response.status_code}",
            )

        # 6th attempt should be locked out
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "wrongpass",
        })
        self.assertEqual(response.status_code, 429)

    def test_lockout_blocks_correct_password_too(self):
        """Even with the correct password, locked out user can't login."""
        for _ in range(5):
            self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })

        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, 429)

    def test_reset_on_success(self):
        """Successful login resets the failure counter."""
        for _ in range(3):
            self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })

        # Successful login resets counter
        response = self.client.post("/api/auth/login/", {
            "email": "test@example.com",
            "password": "testpass123",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # Can fail again without being locked out
        self.client.post("/api/auth/logout/")
        for _ in range(3):
            response = self.client.post("/api/auth/login/", {
                "email": "test@example.com",
                "password": "wrongpass",
            })
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


class MePatchAPITest(TestCase):
    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="alice@example.com",
            email="alice@example.com",
            password="testpass123",
            first_name="Alice",
            last_name="Smith",
        )

    def _login(self):
        self.client.force_login(self.user)

    def test_me_patch_updates_first_and_last_name(self):
        self._login()
        res = self.client.patch(
            "/api/auth/me/",
            {"first_name": "Alicia", "last_name": "Jones"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "Alicia")
        self.assertEqual(self.user.last_name, "Jones")
        self.assertEqual(res.json()["first_name"], "Alicia")
        self.assertEqual(res.json()["last_name"], "Jones")

    def test_me_patch_trims_whitespace(self):
        self._login()
        res = self.client.patch(
            "/api/auth/me/",
            {"first_name": "  Bob  "},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "Bob")

    def test_me_patch_ignores_public_id(self):
        # public_id is immutable; the only PATCH-accepted fields are in
        # ME_EDITABLE_FIELDS. Sending it in the body must be silently ignored.
        self.client.force_login(self.user)
        original = self.user.public_id
        res = self.client.patch(
            "/api/auth/me/",
            {"public_id": "BTL-HACKED", "first_name": "Renamed"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertEqual(self.user.public_id, original)
        self.assertEqual(self.user.first_name, "Renamed")

    def test_me_patch_ignores_unknown_fields(self):
        self._login()
        res = self.client.patch(
            "/api/auth/me/",
            {"first_name": "Kept", "is_tenant_owner": True, "is_staff": True, "email": "new@x.com"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "Kept")
        self.assertEqual(self.user.email, "alice@example.com")
        self.assertFalse(self.user.is_staff)
        self.assertFalse(self.user.is_tenant_owner)

    def test_me_patch_rejects_too_long(self):
        self._login()
        res = self.client.patch(
            "/api/auth/me/",
            {"first_name": "a" * 151},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("first_name", res.json())

    def test_me_patch_rejects_anonymous(self):
        res = self.client.patch(
            "/api/auth/me/",
            {"first_name": "Nobody"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_me_get_still_works(self):
        self._login()
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.json()["first_name"], "Alice")


class ChangePasswordAPITest(TestCase):
    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="bob@example.com",
            email="bob@example.com",
            password="CorrectHorseBatteryStaple1",
        )

    def _login(self):
        self.client.force_login(self.user)

    def test_change_password_success(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "CorrectHorseBatteryStaple1",
                "new_password": "NewStrongPass-42!",
                "confirm_password": "NewStrongPass-42!",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewStrongPass-42!"))
        self.assertFalse(self.user.check_password("CorrectHorseBatteryStaple1"))

    def test_change_password_session_stays_valid(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "CorrectHorseBatteryStaple1",
                "new_password": "NewStrongPass-42!",
                "confirm_password": "NewStrongPass-42!",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        # Session should still be valid for authenticated endpoints.
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, status.HTTP_200_OK)

    def test_change_password_wrong_current(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "WrongPassword9",
                "new_password": "NewStrongPass-42!",
                "confirm_password": "NewStrongPass-42!",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("current_password", res.json())
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("CorrectHorseBatteryStaple1"))

    def test_change_password_mismatch_confirm(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "CorrectHorseBatteryStaple1",
                "new_password": "NewStrongPass-42!",
                "confirm_password": "Different-42!",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("confirm_password", res.json())

    def test_change_password_too_short(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "CorrectHorseBatteryStaple1",
                "new_password": "short",
                "confirm_password": "short",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_password", res.json())

    def test_change_password_same_as_current(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "CorrectHorseBatteryStaple1",
                "new_password": "CorrectHorseBatteryStaple1",
                "confirm_password": "CorrectHorseBatteryStaple1",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_password", res.json())

    def test_change_password_missing_fields(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {"current_password": "CorrectHorseBatteryStaple1"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_change_password_rejects_anonymous(self):
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "x",
                "new_password": "y",
                "confirm_password": "y",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class SetPasswordForSocialUserAPITest(TestCase):
    """Users who signed up via social login (Google, etc.) have no usable
    password — they can SET one without providing a current_password."""

    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="social@example.com",
            email="social@example.com",
        )
        self.user.set_unusable_password()
        self.user.save()

    def _login(self):
        self.client.force_login(self.user)

    def test_me_reports_has_password_false_for_social_user(self):
        self._login()
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.json()["has_password"])

    def test_me_reports_has_password_true_for_normal_user(self):
        other = User.objects.create_user(
            username="normal@example.com",
            email="normal@example.com",
            password="SomeValidPass-1",
        )
        self.client.force_login(other)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.json()["has_password"])

    def test_social_user_can_set_password_without_current(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "new_password": "NewStrongPass-42!",
                "confirm_password": "NewStrongPass-42!",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.has_usable_password())
        self.assertTrue(self.user.check_password("NewStrongPass-42!"))

    def test_social_user_set_password_ignores_current_if_sent(self):
        """If the client mistakenly sends current_password for a social user,
        it's ignored and the password is set without verification."""
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "current_password": "whatever",
                "new_password": "NewStrongPass-42!",
                "confirm_password": "NewStrongPass-42!",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)

    def test_social_user_still_needs_matching_confirm(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "new_password": "NewStrongPass-42!",
                "confirm_password": "Different-42!",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("confirm_password", res.json())

    def test_social_user_still_needs_strong_password(self):
        self._login()
        res = self.client.post(
            "/api/auth/change-password/",
            {
                "new_password": "short",
                "confirm_password": "short",
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_password", res.json())

    def test_after_setting_password_user_can_login_with_it(self):
        self._login()
        self.client.post(
            "/api/auth/change-password/",
            {
                "new_password": "NewStrongPass-42!",
                "confirm_password": "NewStrongPass-42!",
            },
            format="json",
        )
        self.client.logout()
        res = self.client.post(
            "/api/auth/login/",
            {"email": "social@example.com", "password": "NewStrongPass-42!"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)


@override_settings(EMAIL_SEND_ASYNC=False)
class ForgotPasswordAPITest(TestCase):
    def setUp(self):
        # The forgot-password throttle counts in the cache, which outlives
        # each test's DB rollback.
        cache.clear()
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="test@example.com",
            email="test@example.com",
            password="testpass123",
        )

    def test_forgot_password_sends_email(self):
        response = self.client.post("/api/auth/forgot-password/", {
            "email": "test@example.com",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("reset", mail.outbox[0].subject.lower())

    def test_forgot_password_nonexistent_email_still_200(self):
        response = self.client.post("/api/auth/forgot-password/", {
            "email": "nobody@example.com",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 0)

    def test_forgot_password_missing_email(self):
        response = self.client.post("/api/auth/forgot-password/", {})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    @override_settings(FRONTEND_URL="https://app.example.com")
    def test_forgot_password_link_uses_frontend_url(self):
        self.client.post("/api/auth/forgot-password/", {"email": "test@example.com"})
        self.assertIn("https://app.example.com/reset-password?uid=", mail.outbox[0].body)
        self.assertNotIn("localhost:5173", mail.outbox[0].body)

    @override_settings(FRONTEND_URL="https://example.com/app/")
    def test_forgot_password_link_keeps_frontend_url_path(self):
        self.client.post("/api/auth/forgot-password/", {"email": "test@example.com"})
        self.assertIn("https://example.com/app/reset-password?uid=", mail.outbox[0].body)

    def test_forgot_password_caps_mails_per_inbox_without_429(self):
        # Rotating IPs can't mail-bomb one inbox, and the cap never answers
        # 429 (which would let anyone lock a victim out of resetting).
        for i in range(5):
            res = self.client.post(
                "/api/auth/forgot-password/", {"email": "test@example.com"},
                REMOTE_ADDR=f"10.0.0.{i}",
            )
            self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 3)

    def test_forgot_password_non_ascii_email_is_a_silent_200(self):
        res = self.client.post("/api/auth/forgot-password/", {"email": "test@exаmple.com"})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 0)

    def test_forgot_password_non_object_body_is_400(self):
        res = self.client.post("/api/auth/forgot-password/", ["x"], format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_forgot_password_ignores_forged_x_forwarded_for(self):
        # NUM_PROXIES=0: the per-IP bucket keys on REMOTE_ADDR, so a forged
        # X-Forwarded-For can't mint fresh buckets.
        for i in range(3):
            self.client.post(
                "/api/auth/forgot-password/", {"email": f"user{i}@example.com"},
                HTTP_X_FORWARDED_FOR=f"203.0.113.{i}",
            )
        res = self.client.post(
            "/api/auth/forgot-password/", {"email": "other@example.com"},
            HTTP_X_FORWARDED_FOR="203.0.113.200",
        )
        self.assertEqual(res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)

    def test_forgot_password_mail_failure_is_not_an_error(self):
        # A 500 only for existing accounts would itself leak which exist.
        with patch("core.mail.send_mail", side_effect=OSError("smtp down")):
            res = self.client.post("/api/auth/forgot-password/", {"email": "test@example.com"})
        self.assertEqual(res.status_code, status.HTTP_200_OK)

    def test_forgot_password_does_not_log_reset_token(self):
        # A logged reset URL is a working account-takeover link for anyone
        # with log access.
        with self.assertLogs("api.views_auth", level="INFO") as logs:
            self.client.post("/api/auth/forgot-password/", {"email": "test@example.com"})
        output = "\n".join(logs.output)
        self.assertNotIn("token=", output)
        self.assertNotIn("reset-password", output)


class HijackedSessionIdentityTest(TestCase):
    """Hijack is for support: no permanent identity changes on the target."""

    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.user = User.objects.create_user(email="target@example.com", password="testpass123")
        self.client.force_login(self.user)
        session = self.client.session
        session["hijack_history"] = ["some-staff-id"]
        session.save()

    def _assert_blocked(self, res):
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res.data["code"], "hijacked_session")

    def test_change_password_blocked(self):
        self._assert_blocked(self.client.post("/api/auth/change-password/", {
            "current_password": "testpass123", "new_password": "Xk9!pQ2#vLm7", "confirm_password": "Xk9!pQ2#vLm7",
        }, format="json"))

    def test_email_change_blocked(self):
        self._assert_blocked(self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123", "new_email": "mine@example.com",
        }, format="json"))

    def test_2fa_endpoints_blocked(self):
        for path in (
            "/api/auth/me/2fa/setup/", "/api/auth/me/2fa/confirm/", "/api/auth/me/2fa/disable/",
            "/api/auth/me/2fa/regenerate-codes/",
        ):
            self._assert_blocked(self.client.post(path, {}, format="json"))
        self._assert_blocked(self.client.patch("/api/auth/me/tenant/require-2fa/", {}, format="json"))

    def test_session_revocation_blocked(self):
        import uuid

        self._assert_blocked(self.client.post("/api/auth/me/sessions/revoke-others/", {}, format="json"))
        self._assert_blocked(self.client.delete(f"/api/auth/me/sessions/{uuid.uuid4()}/"))

    def test_email_resend_and_confirm_blocked(self):
        self._assert_blocked(self.client.post("/api/auth/me/email/resend/", {}, format="json"))
        self._assert_blocked(self.client.post("/api/auth/email/confirm/some-key/", {}, format="json"))


class ResetPasswordAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="test@example.com",
            email="test@example.com",
            password="oldpass123",
        )
        self.uid = urlsafe_base64_encode(force_bytes(self.user.pk))
        self.token = default_token_generator.make_token(self.user)

    def test_reset_password_success(self):
        response = self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": self.token,
            "new_password": "newpass456",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("newpass456"))

    def test_reset_password_verifies_the_email(self):
        # Following the emailed link proves inbox control: activates accounts
        # created by plain staff (unverified EmailAddress, no password).
        from allauth.account.models import EmailAddress

        EmailAddress.objects.create(user=self.user, email="test@example.com", verified=False, primary=True)
        self.client.post("/api/auth/reset-password/", {
            "uid": self.uid, "token": self.token, "new_password": "newpass456",
        })
        address = EmailAddress.objects.get(user=self.user)
        self.assertTrue(address.verified)

    def test_reset_password_keeps_a_pending_email_change(self):
        from allauth.account.models import EmailAddress

        EmailAddress.objects.create(user=self.user, email="test@example.com", verified=True, primary=True)
        EmailAddress.objects.create(user=self.user, email="new@example.com", verified=False, primary=False)
        self.client.post("/api/auth/reset-password/", {
            "uid": self.uid, "token": self.token, "new_password": "newpass456",
        })
        self.assertTrue(EmailAddress.objects.filter(user=self.user, email="new@example.com", verified=False).exists())

    def test_reset_password_invalid_token(self):
        response = self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": "invalid-token",
            "new_password": "newpass456",
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reset_password_invalid_uid(self):
        response = self.client.post("/api/auth/reset-password/", {
            "uid": "invalid",
            "token": self.token,
            "new_password": "newpass456",
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reset_password_missing_fields(self):
        response = self.client.post("/api/auth/reset-password/", {})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_token_invalid_after_use(self):
        self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": self.token,
            "new_password": "newpass456",
        })
        response = self.client.post("/api/auth/reset-password/", {
            "uid": self.uid,
            "token": self.token,
            "new_password": "anotherpass789",
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class EmailChangeAPITest(TestCase):
    """Two-step verification flow for self-service email change."""

    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="alice", email="alice@example.com", password="testpass123",
        )
        self.client.force_login(self.user)

    # -- Request --

    def test_request_rejects_non_string_email(self):
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123", "new_email": ["a@example.com"],
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_email", res.data)

    def test_request_rejects_email_differing_only_in_case(self):
        User.objects.create_user(email="taken@example.com", password="x")
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123", "new_email": "TAKEN@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_request_rejects_non_ascii_email(self):
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "alice@exаmple.com",  # Cyrillic "а"
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_email", res.data)


    def test_request_anonymous_is_forbidden(self):
        self.client.logout()
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "new@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_request_success_creates_pending_and_sends_mail(self):
        from allauth.account.models import EmailAddress
        mail.outbox = []
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "new@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        self.assertEqual(res.data["pending_email"], "new@example.com")
        self.user.refresh_from_db()
        # User.email is NOT changed yet — verification pending.
        self.assertEqual(self.user.email, "alice@example.com")
        # A pending EmailAddress row exists.
        pending = EmailAddress.objects.get(user=self.user, primary=False, verified=False)
        self.assertEqual(pending.email, "new@example.com")
        # Confirmation email was sent.
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("new@example.com", mail.outbox[0].to)

    def test_request_wrong_password_returns_400_with_field_key(self):
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "wrongpass",
            "new_email": "new@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("current_password", res.data)

    def test_request_missing_password_returns_400(self):
        res = self.client.post("/api/auth/me/email/", {
            "new_email": "new@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("current_password", res.data)

    def test_request_invalid_email_returns_400(self):
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "not-an-email",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_email", res.data)

    def test_request_same_as_current_email_returns_400(self):
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "alice@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_email", res.data)

    def test_request_email_in_use_by_another_user_returns_400(self):
        User.objects.create_user(username="bob", email="bob@example.com", password="x")
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "bob@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("new_email", res.data)

    def test_request_overwrites_previous_pending(self):
        from allauth.account.models import EmailAddress
        self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "first-attempt@example.com",
        }, format="json")
        self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "second-attempt@example.com",
        }, format="json")
        pending_qs = EmailAddress.objects.filter(user=self.user, verified=False)
        self.assertEqual(pending_qs.count(), 1)
        self.assertEqual(pending_qs.first().email, "second-attempt@example.com")

    # -- Pending GET / DELETE --

    def test_pending_get_returns_null_when_none(self):
        res = self.client.get("/api/auth/me/email/pending/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIsNone(res.data["pending_email"])

    def test_pending_get_returns_address_when_present(self):
        self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "pending@example.com",
        }, format="json")
        res = self.client.get("/api/auth/me/email/pending/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["pending_email"], "pending@example.com")
        self.assertIsNotNone(res.data["sent_at"])

    def test_pending_delete_clears_pending(self):
        from allauth.account.models import EmailAddress, EmailConfirmation
        self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "pending@example.com",
        }, format="json")
        res = self.client.delete("/api/auth/me/email/pending/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(EmailAddress.objects.filter(user=self.user, verified=False).exists())
        self.assertFalse(EmailConfirmation.objects.filter(email_address__user=self.user).exists())

    # -- Resend --

    def test_resend_404_when_no_pending(self):
        res = self.client.post("/api/auth/me/email/resend/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_resend_sends_another_mail(self):
        self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": "pending@example.com",
        }, format="json")
        mail.outbox = []
        res = self.client.post("/api/auth/me/email/resend/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 1)

    # -- Confirm --

    def _request_and_get_key(self, new_email):
        from allauth.account.models import EmailConfirmation
        self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123",
            "new_email": new_email,
        }, format="json")
        return EmailConfirmation.objects.filter(
            email_address__user=self.user
        ).order_by("-sent").first().key

    def test_confirm_swaps_email_and_writes_audit_entry(self):
        from allauth.account.models import EmailAddress
        from core.models import AuditLog
        key = self._request_and_get_key("confirmed@example.com")
        # Logout to verify confirm is public.
        self.client.logout()
        res = self.client.post(f"/api/auth/email/confirm/{key}/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(res.data["email"], "confirmed@example.com")
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "confirmed@example.com")
        # Old EmailAddress rows are gone — only the new primary remains.
        rows = EmailAddress.objects.filter(user=self.user)
        self.assertEqual(rows.count(), 1)
        self.assertTrue(rows.first().primary)
        self.assertTrue(rows.first().verified)
        # Audit entry written.
        entry = AuditLog.objects.get(model_name="User", object_id=str(self.user.pk))
        self.assertEqual(entry.action, "update")
        self.assertEqual(
            entry.metadata["changed_fields"]["email"],
            {"from": "alice@example.com", "to": "confirmed@example.com"},
        )

    def test_confirm_invalid_key_returns_400(self):
        res = self.client.post("/api/auth/email/confirm/not-a-real-key/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_confirm_email_taken_between_request_and_confirm_returns_409(self):
        key = self._request_and_get_key("racy@example.com")
        # Another user grabs the email after the request was made.
        User.objects.create_user(username="racer", email="racy@example.com", password="x")
        res = self.client.post(f"/api/auth/email/confirm/{key}/")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "alice@example.com")  # Unchanged.

    def test_login_with_new_email_works_after_confirm(self):
        key = self._request_and_get_key("postchange@example.com")
        self.client.post(f"/api/auth/email/confirm/{key}/")
        self.client.logout()
        res = self.client.post("/api/auth/login/", {
            "email": "postchange@example.com",
            "password": "testpass123",
        })
        self.assertEqual(res.status_code, status.HTTP_200_OK)

    def test_login_with_old_email_fails_after_confirm(self):
        key = self._request_and_get_key("postchange@example.com")
        self.client.post(f"/api/auth/email/confirm/{key}/")
        self.client.logout()
        res = self.client.post("/api/auth/login/", {
            "email": "alice@example.com",
            "password": "testpass123",
        })
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_confirm_notifies_the_old_address(self):
        key = self._request_and_get_key("moved@example.com")
        mail.outbox = []
        with self.captureOnCommitCallbacks(execute=True):
            res = self.client.post(f"/api/auth/email/confirm/{key}/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        to_old = [m for m in mail.outbox if m.to == ["alice@example.com"]]
        self.assertEqual(len(to_old), 1, [m.to for m in mail.outbox])
        notice = to_old[0]
        self.assertNotIn("moved@example.com", notice.subject)
        self.assertNotIn("moved@example.com", notice.body)

    def test_failed_confirm_does_not_notify_the_old_address(self):
        mail.outbox = []
        with self.captureOnCommitCallbacks(execute=True):
            res = self.client.post("/api/auth/email/confirm/not-a-real-key/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse([m for m in mail.outbox if "alice@example.com" in m.to])


@override_settings(STAFF_REQUIRE_2FA=True)
class Staff2FARequiredTest(TestCase):
    def setUp(self):
        from django_otp.plugins.otp_totp.models import TOTPDevice

        axes_reset()
        self.client = APIClient()
        self.staff = User.objects.create_user(email="staff@example.com", password="testpass123", is_staff=True)
        TOTPDevice.objects.create(user=self.staff, name="phone", confirmed=True)
        self.client.force_login(self.staff)

    def test_status_reports_staff_requirement(self):
        res = self.client.get("/api/auth/me/2fa/status/")
        self.assertTrue(res.data["staff_required"])

    def test_staff_cannot_disable_2fa(self):
        res = self.client.post("/api/auth/me/2fa/disable/", {"password": "testpass123", "code": "000000"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "staff_2fa_required")


class EmailChangeErrorCodesTest(TestCase):
    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.user = User.objects.create_user(email="alice@example.com", password="testpass123")
        User.objects.create_user(email="taken@example.com", password="x")
        self.client.force_login(self.user)

    def test_taken_email_has_a_code(self):
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123", "new_email": "taken@example.com",
        }, format="json")
        self.assertEqual(res.data["code"], "email_in_use")

    def test_wrong_current_password_has_a_code(self):
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "wrongpass", "new_email": "new@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "current_password_invalid")

    def test_missing_fields_have_a_code(self):
        res = self.client.post("/api/auth/me/email/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "required")


class LoginErrorCodesTest(TestCase):
    def setUp(self):
        axes_reset()
        self.client = APIClient()
        self.user = User.objects.create_user(email="ada@example.com", password="testpass123")

    def _login(self, email="ada@example.com", password="testpass123"):
        return self.client.post("/api/auth/login/", {"email": email, "password": password}, format="json")

    def test_non_object_body_is_a_400_not_a_500(self):
        for path in ("/api/auth/login/", "/api/auth/login/otp/", "/api/auth/forgot-password/"):
            res = self.client.post(path, ["x"], format="json")
            self.assertLess(res.status_code, 500, path)

    def test_wrong_password_code(self):
        res = self._login(password="wrongpass")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(res.data["code"], "invalid_credentials")

    def test_missing_fields_code(self):
        for body in ({"email": "ada@example.com"}, {"password": "testpass123"}):
            res = self.client.post("/api/auth/login/", body, format="json")
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertEqual(res.data["code"], "required")

    def test_locked_code(self):
        for _ in range(5):
            self._login(password="wrongpass")
        res = self._login()
        self.assertEqual(res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(res.data["code"], "locked")

    def test_fullwidth_domain_logs_into_ascii_account(self):
        res = self._login(email="ada@ｅｘａｍｐｌｅ.com")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(res.data["email"], "ada@example.com")

    def test_non_string_email_is_not_a_500(self):
        res = self.client.post("/api/auth/login/", {"email": 12345, "password": "x"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(res.data["code"], "invalid_credentials")

    def test_hijacked_session_cannot_log_in(self):
        self.client.force_login(self.user)
        session = self.client.session
        session["hijack_history"] = ["some-staff-id"]
        session.save()
        res = self._login()
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res.data["code"], "hijacked_session")


class PendingEmailHijackTest(TestCase):
    def test_cancel_blocked_and_pending_kept(self):
        from allauth.account.models import EmailAddress

        client = APIClient()
        user = User.objects.create_user(email="alice@example.com", password="testpass123")
        pending = EmailAddress.objects.create(user=user, email="new@example.com", verified=False, primary=False)
        client.force_login(user)
        session = client.session
        session["hijack_history"] = ["some-staff-id"]
        session.save()
        res = client.delete("/api/auth/me/email/pending/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res.data["code"], "hijacked_session")
        self.assertTrue(EmailAddress.objects.filter(pk=pending.pk).exists())


@override_settings(EMAIL_SEND_ASYNC=False)
class ForgotPasswordInactiveUserTest(TestCase):
    def test_inactive_user_gets_no_mail_and_the_unknown_email_response(self):
        cache.clear()
        client = APIClient()
        User.objects.create_user(email="gone@example.com", password="x", is_active=False)
        inactive = client.post("/api/auth/forgot-password/", {"email": "gone@example.com"})
        unknown = client.post("/api/auth/forgot-password/", {"email": "nobody@example.com"})
        self.assertEqual(inactive.status_code, status.HTTP_200_OK)
        self.assertEqual(inactive.data, unknown.data)
        self.assertEqual(mail.outbox, [])


class AnonymousEndpointsCsrfTest(TestCase):
    """Anonymous POST endpoints enforce CSRF (login CSRF)."""

    def setUp(self):
        axes_reset()
        cache.clear()
        self.client = APIClient(enforce_csrf_checks=True)

    def test_login_without_token_is_rejected(self):
        res = self.client.post("/api/auth/login/", {"email": "a@example.com", "password": "x"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res.data["code"], "csrf_failed")

    def test_login_with_token_reaches_the_view(self):
        token = self.client.get("/api/auth/csrf/").data["csrfToken"]
        self.assertIn("csrftoken", self.client.cookies)
        res = self.client.post(
            "/api/auth/login/", {"email": "a@example.com", "password": "x"}, format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED, res.content)
        self.assertEqual(res.data["code"], "invalid_credentials")

    def test_other_anonymous_endpoints_reject_without_token(self):
        for path, body in (
            ("/api/auth/login/otp/", {"otp_token": "x", "code": "000000"}),
            ("/api/auth/forgot-password/", {"email": "a@example.com"}),
            ("/api/team/accept-invite/", {"token": "x"}),
            ("/api/auth/2fa/activate/", {"token": "x"}),
        ):
            with self.subTest(path=path):
                res = self.client.post(path, body, format="json")
                self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
                self.assertEqual(res.data["code"], "csrf_failed")


class EmailChangeReauthTest(TestCase):
    def setUp(self):
        axes_reset()
        self.client = APIClient()

    def _request(self, **body):
        return self.client.post("/api/auth/me/email/", {"new_email": "new@example.com", **body}, format="json")

    def test_2fa_user_must_send_a_valid_code(self):
        from django_otp.oath import totp
        from django_otp.plugins.otp_totp.models import TOTPDevice

        user = User.objects.create_user(email="alice@example.com", password="testpass123")
        device = TOTPDevice.objects.create(user=user, name="default", confirmed=True)
        self.client.force_login(user)

        res = self._request(current_password="testpass123")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "required")
        self.assertIn("otp_code", res.data)

        res = self._request(current_password="testpass123", otp_code="000000")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "invalid_otp")

        # django-otp throttles verification after a failure; clear it.
        TOTPDevice.objects.filter(pk=device.pk).update(throttling_failure_count=0, throttling_failure_timestamp=None)
        code = f"{totp(device.bin_key, step=device.step, t0=device.t0, digits=device.digits):06d}"
        res = self._request(current_password="testpass123", otp_code=code)
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)

    def _passwordless_user(self):
        user = User.objects.create_user(email="alice@example.com")
        user.set_unusable_password()
        user.save()
        return user

    def test_passwordless_user_needs_a_recent_login(self):
        import time

        self.client.force_login(self._passwordless_user())
        self.assertIsInstance(self.client.session.get("auth_time"), int)
        session = self.client.session
        del session["auth_time"]
        session.save()
        res = self._request()
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res.data["code"], "reauth_required")

        session = self.client.session
        session["auth_time"] = int(time.time()) - 11 * 60
        session.save()
        res = self._request()
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res.data["code"], "reauth_required")

    def test_passwordless_user_with_fresh_login_succeeds(self):
        self.client.force_login(self._passwordless_user())
        res = self._request()
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)


class ConfirmEmailRevokesIdentityTest(TestCase):
    def test_confirm_revokes_links_and_other_sessions(self):
        from allauth.account.models import EmailAddress, EmailConfirmation
        from allauth.socialaccount.models import SocialAccount
        from django.contrib.sessions.models import Session

        from core.models import AuditLog
        from user_sessions.models import UserSession

        axes_reset()
        user = User.objects.create_user(email="alice@example.com", password="testpass123")
        SocialAccount.objects.create(user=user, provider="google", uid="42")
        client = APIClient()
        client.force_login(user)
        own_key = client.session.session_key
        other = APIClient()
        other.force_login(user)
        other_key = other.session.session_key
        self.assertTrue(UserSession.objects.filter(session_key=other_key).exists())

        res = client.post("/api/auth/me/email/", {
            "current_password": "testpass123", "new_email": "new@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        bob = User.objects.create_user(email="bob@example.com", password="x")
        claim = EmailAddress.objects.create(user=bob, email="new@example.com", verified=False, primary=False)
        key = EmailConfirmation.objects.filter(email_address__user=user).latest("sent").key

        res = client.post(f"/api/auth/email/confirm/{key}/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertFalse(SocialAccount.objects.filter(user=user).exists())
        self.assertFalse(Session.objects.filter(session_key=other_key).exists())
        self.assertFalse(UserSession.objects.filter(session_key=other_key).exists())
        self.assertTrue(Session.objects.filter(session_key=own_key).exists())
        self.assertTrue(UserSession.objects.filter(session_key=own_key).exists())
        self.assertFalse(EmailAddress.objects.filter(pk=claim.pk).exists())
        entry = AuditLog.objects.get(model_name="User", object_id=str(user.pk), action="update")
        self.assertEqual(entry.metadata["revoked"], {"social_accounts": 1, "sessions": 1})
        self.assertEqual(client.get("/api/auth/me/").status_code, status.HTTP_200_OK)


class AxesLockoutResponseTest(TestCase):
    def test_lockout_callable_has_a_code(self):
        import json

        from django.test import RequestFactory

        from api.views_auth import axes_lockout_response

        res = axes_lockout_response(RequestFactory().post("/api/auth/login/"), {"email": "a@example.com"})
        self.assertEqual(res.status_code, 429)
        self.assertEqual(json.loads(res.content)["code"], "locked")

    def test_fifth_failed_login_gets_the_coded_lockout(self):
        axes_reset()
        User.objects.create_user(email="lock@example.com", password="testpass123")
        client = APIClient()
        for _ in range(4):
            res = client.post("/api/auth/login/", {"email": "lock@example.com", "password": "nope"}, format="json")
            self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        res = client.post("/api/auth/login/", {"email": "lock@example.com", "password": "nope"}, format="json")
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.json()["code"], "locked")


class SetFirstPasswordReauthTest(TestCase):
    def setUp(self):
        axes_reset()
        self.user = User.objects.create_user(email="social@example.com")
        self.user.set_unusable_password()
        self.user.save()
        self.client = APIClient()
        self.client.force_login(self.user)

    def _set(self):
        return self.client.post("/api/auth/change-password/", {
            "new_password": "NewStrongPass-42!", "confirm_password": "NewStrongPass-42!",
        }, format="json")

    def test_stale_session_needs_reauth(self):
        session = self.client.session
        del session["auth_time"]
        session.save()
        res = self._set()
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res.data["code"], "reauth_required")
        self.user.refresh_from_db()
        self.assertFalse(self.user.has_usable_password())

    def test_fresh_login_may_set_it(self):
        res = self._set()
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewStrongPass-42!"))


class ConfirmEmailEdgeCasesTest(TestCase):
    def setUp(self):
        axes_reset()
        self.user = User.objects.create_user(email="alice@example.com", password="testpass123")
        self.client = APIClient()
        self.client.force_login(self.user)
        res = self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123", "new_email": "new@example.com",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        from allauth.account.models import EmailConfirmation

        self.key = EmailConfirmation.objects.filter(email_address__user=self.user).latest("sent").key

    def _confirm(self):
        return self.client.post(f"/api/auth/email/confirm/{self.key}/")

    def test_replayed_link_is_invalid(self):
        from allauth.account.models import EmailConfirmation

        self.assertEqual(self._confirm().status_code, status.HTTP_200_OK)
        self.assertFalse(EmailConfirmation.objects.filter(key=self.key).exists())
        res = self._confirm()
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "invalid")

    def test_inactive_user_link_is_rejected(self):
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        res = APIClient().post(f"/api/auth/email/confirm/{self.key}/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, "alice@example.com")

    def test_integrity_error_is_email_in_use(self):
        from django.db import IntegrityError

        with patch("api.views_auth._apply_confirmed_email", side_effect=IntegrityError):
            res = self._confirm()
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.data["code"], "email_in_use")


class EmailChangeRecoveryCodeTest(TestCase):
    def test_recovery_code_is_accepted_and_consumed(self):
        from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
        from django_otp.plugins.otp_totp.models import TOTPDevice

        axes_reset()
        user = User.objects.create_user(email="alice@example.com", password="testpass123")
        TOTPDevice.objects.create(user=user, name="default", confirmed=True)
        static = StaticDevice.objects.create(user=user, name="backup", confirmed=True)
        StaticToken.objects.create(device=static, token="ABCDEFGHJK")
        client = APIClient()
        client.force_login(user)
        body = {"current_password": "testpass123", "otp_code": "abcdefghjk", "new_email": "new@example.com"}
        res = client.post("/api/auth/me/email/", body, format="json")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        self.assertFalse(StaticToken.objects.filter(device=static).exists())
        res = client.post("/api/auth/me/email/", {**body, "new_email": "other@example.com"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "invalid_otp")


class SessionEndpointsCsrfTest(TestCase):
    def test_session_auth_without_token_has_csrf_code(self):
        axes_reset()
        user = User.objects.create_user(email="alice@example.com", password="testpass123")
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(user)
        for method, path, body in (
            ("patch", "/api/auth/theme/", {"theme": "dark"}),
            ("post", "/api/auth/me/email/", {"current_password": "testpass123", "new_email": "n@example.com"}),
        ):
            with self.subTest(path=path):
                res = getattr(client, method)(path, body, format="json")
                self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
                self.assertEqual(res.data["code"], "csrf_failed")


class EmailChangeValidatesBeforeSpendingCodeTest(TestCase):
    """The address is checked before re-authentication, so a rejected
    address doesn't spend a single-use recovery code."""

    def setUp(self):
        from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
        from django_otp.plugins.otp_totp.models import TOTPDevice

        axes_reset()
        self.user = User.objects.create_user(email="alice@example.com", password="testpass123")
        User.objects.create_user(email="taken@example.com", password="x")
        TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        self.static = StaticDevice.objects.create(user=self.user, name="recovery", confirmed=True)
        StaticToken.objects.create(device=self.static, token="ABCDEFGHJK")
        self.client = APIClient()
        self.client.force_login(self.user)

    def _request(self, new_email):
        return self.client.post("/api/auth/me/email/", {
            "current_password": "testpass123", "otp_code": "ABCDEFGHJK", "new_email": new_email,
        }, format="json")

    def test_rejected_address_keeps_the_recovery_code(self):
        for new_email, code in (("taken@example.com", "email_in_use"), ("alice@example.com", "email_unchanged")):
            with self.subTest(code=code):
                res = self._request(new_email)
                self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertEqual(res.data["code"], code)
                self.assertTrue(self.static.token_set.filter(token="ABCDEFGHJK").exists())
        res = self._request("new@example.com")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        self.assertFalse(self.static.token_set.exists())
