import re

from django_otp.oath import totp
from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
from django_otp.plugins.otp_totp.models import TOTPDevice
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from api.views_2fa import generate_otp_token, generate_setup_token
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant


def _current_totp(device: TOTPDevice) -> str:
    """Compute the current valid 6-digit code for a device — the same way
    django-otp does internally. Tests can't rely on a pre-baked code."""
    return f"{totp(device.bin_key, step=device.step, t0=device.t0, digits=device.digits):06d}"


class TwoFactorEnableTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        self.client = APIClient()
        self.client.force_login(self.user)

    def test_setup_returns_otpauth_uri(self):
        res = self.client.post("/api/auth/me/2fa/setup/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertTrue(res.data["otpauth_uri"].startswith("otpauth://totp/"))

    def test_setup_uri_names_the_issuer(self):
        res = self.client.post("/api/auth/me/2fa/setup/")
        uri = res.data["otpauth_uri"]
        self.assertTrue(uri.startswith("otpauth://totp/Botlya%3Aada%40example.com?"), uri)
        self.assertIn("issuer=Botlya", uri)

    def test_setup_creates_unconfirmed_device(self):
        self.client.post("/api/auth/me/2fa/setup/")
        device = TOTPDevice.objects.get(user=self.user)
        self.assertFalse(device.confirmed)

    def test_setup_blocked_when_already_enabled(self):
        TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        res = self.client.post("/api/auth/me/2fa/setup/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_confirm_with_wrong_code_returns_400(self):
        self.client.post("/api/auth/me/2fa/setup/")
        res = self.client.post(
            "/api/auth/me/2fa/confirm/", {"code": "000000", "current_password": "testpass123"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("code", res.data)
        self.assertNotEqual(res.data["code"], "required")

    def test_confirm_with_right_code_returns_recovery_codes(self):
        self.client.post("/api/auth/me/2fa/setup/")
        device = TOTPDevice.objects.get(user=self.user, confirmed=False)
        res = self.client.post(
            "/api/auth/me/2fa/confirm/",
            {"code": _current_totp(device), "current_password": "testpass123"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        device.refresh_from_db()
        self.assertTrue(device.confirmed)

    def test_status_reflects_state(self):
        res = self.client.get("/api/auth/me/2fa/status/")
        self.assertFalse(res.data["enabled"])
        # After enabling…
        self.client.post("/api/auth/me/2fa/setup/")
        device = TOTPDevice.objects.get(user=self.user, confirmed=False)
        res = self.client.post(
            "/api/auth/me/2fa/confirm/",
            {"code": _current_totp(device), "current_password": "testpass123"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        res = self.client.get("/api/auth/me/2fa/status/")
        self.assertTrue(res.data["enabled"])
        self.assertEqual(res.data["recovery_codes_remaining"], 10)


class TwoFactorLoginTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        # Pre-confirm a TOTP device.
        self.device = TOTPDevice.objects.create(
            user=self.user, name="default", confirmed=True,
        )
        # Pre-confirm a recovery code.
        self.recovery_device = StaticDevice.objects.create(
            user=self.user, name="recovery", confirmed=True,
        )
        StaticToken.objects.create(device=self.recovery_device, token="ABCDEFGHJK")
        self.client = APIClient()

    def test_login_with_password_returns_otp_challenge(self):
        res = self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        self.assertTrue(res.data["requires_otp"])
        self.assertTrue(res.data["otp_token"])
        # The user is NOT logged in yet — session may exist (Django creates
        # an empty one for CSRF), but it has no `_auth_user_id` until the
        # OTP step completes.
        self.assertIsNone(self.client.session.get("_auth_user_id"))

    def test_login_otp_invalid_token_returns_400(self):
        res = self.client.post("/api/auth/login/otp/", {
            "otp_token": "garbage", "code": "000000",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_login_otp_wrong_code_returns_401(self):
        res = self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")
        token = res.data["otp_token"]
        res = self.client.post("/api/auth/login/otp/", {
            "otp_token": token, "code": "000000",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_login_otp_with_valid_totp_creates_session(self):
        res = self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")
        token = res.data["otp_token"]
        res = self.client.post("/api/auth/login/otp/", {
            "otp_token": token, "code": _current_totp(self.device),
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(res.data["email"], "ada@example.com")

    def test_login_otp_with_recovery_code_consumes_it(self):
        token = generate_otp_token(self.user)
        # First use → success.
        res = self.client.post("/api/auth/login/otp/", {
            "otp_token": token, "code": "ABCDEFGHJK",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        # Same code reused → 401 (consumed).
        self.client.logout()
        token2 = generate_otp_token(self.user)
        res = self.client.post("/api/auth/login/otp/", {
            "otp_token": token2, "code": "ABCDEFGHJK",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)


class TwoFactorDisableTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        self.device = TOTPDevice.objects.create(
            user=self.user, name="default", confirmed=True,
        )
        self.client = APIClient()
        self.client.force_login(self.user)

    def test_disable_wrong_password_returns_400(self):
        res = self.client.post(
            "/api/auth/me/2fa/disable/",
            {"current_password": "wrong", "code": _current_totp(self.device)},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_disable_wrong_code_returns_400(self):
        res = self.client.post(
            "/api/auth/me/2fa/disable/",
            {"current_password": "testpass123", "code": "000000"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_disable_success(self):
        res = self.client.post(
            "/api/auth/me/2fa/disable/",
            {"current_password": "testpass123", "code": _current_totp(self.device)},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        self.assertFalse(TOTPDevice.objects.filter(user=self.user).exists())

    def test_disable_blocked_by_tenant_enforcement(self):
        from tenants.models import TenantMembership, Workspace

        tenant = Tenant.objects.create(name="Acme", require_2fa=True)
        TenantMembership.objects.create(user=self.user, tenant=tenant)
        # Anchor the user's active workspace inside the new tenant so the
        # 2FA enforcement check resolves the tenant correctly.
        workspace = Workspace.objects.filter(tenant=tenant).first()
        if workspace is not None:
            self.user.active_workspace = workspace
            self.user.save(update_fields=["active_workspace"])
        res = self.client.post(
            "/api/auth/me/2fa/disable/",
            {"current_password": "testpass123", "code": _current_totp(self.device)},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(TOTPDevice.objects.filter(user=self.user).exists())


class TwoFactorRegenerateCodesTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        self.client = APIClient()
        self.client.force_login(self.user)

    def test_regenerate_returns_10_new_codes(self):
        device = TOTPDevice.objects.get(user=self.user, confirmed=True)
        res = self.client.post(
            "/api/auth/me/2fa/regenerate-codes/",
            {"current_password": "testpass123", "code": _current_totp(device)}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)


class TwoFactorTenantEnforcementTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme", require_2fa=True)
        self.user = create_user_with_tenant(
            tenant=self.tenant,
            email="ada@example.com", password="testpass123",
        )
        self.client = APIClient()

    def test_login_returns_setup_challenge_when_tenant_requires(self):
        res = self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        self.assertTrue(res.data["requires_2fa_setup"])
        self.assertTrue(res.data["setup_token"])

    def test_setup_with_setup_token_works_anonymous(self):
        token = generate_setup_token(self.user)
        res = self.client.post(
            "/api/auth/me/2fa/setup/", HTTP_X_SETUP_TOKEN=token,
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertTrue(res.data["otpauth_uri"].startswith("otpauth://"))

    def test_confirm_with_setup_token_works_anonymous(self):
        token = generate_setup_token(self.user)
        self.client.post("/api/auth/me/2fa/setup/", HTTP_X_SETUP_TOKEN=token)
        device = TOTPDevice.objects.get(user=self.user, confirmed=False)
        res = self.client.post(
            "/api/auth/me/2fa/confirm/",
            {"code": _current_totp(device)}, format="json",
            HTTP_X_SETUP_TOKEN=token,
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        # Forced-enrollment path: the response also includes the user
        # payload because the backend completes the login on behalf of the
        # user (essential for social-only users who have no password to
        # retry with).
        self.assertIn("user", res.data)
        self.assertEqual(res.data["user"]["email"], self.user.email)
        # Session is set.
        self.assertEqual(str(self.client.session.get("_auth_user_id")), str(self.user.pk))

    def test_confirm_in_session_flow_does_NOT_include_user_payload(self):
        # Regular opt-in: user already has a session; confirm should not
        # re-issue the user payload (no need; they're already logged in).
        another_client = APIClient()
        another_client.force_login(self.user)
        another_client.post("/api/auth/me/2fa/setup/")
        device = TOTPDevice.objects.get(user=self.user, confirmed=False)
        res = another_client.post(
            "/api/auth/me/2fa/confirm/",
            {"code": _current_totp(device), "current_password": "testpass123"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        self.assertNotIn("user", res.data)


class TwoFactorTokenExpiryTest(TestCase):
    """The signed tokens have a TTL — expired tokens must be rejected."""

    def setUp(self):
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        self.client = APIClient()

    def test_expired_otp_token_returns_400(self):
        # Sign a token with a stale timestamp by mocking time.time during
        # signing — when the view verifies with the default max_age, the
        # token is already past expiry.
        import time as time_module
        from unittest.mock import patch
        from api.views_2fa import OTP_TOKEN_TTL_SECONDS
        fake_past = time_module.time() - (OTP_TOKEN_TTL_SECONDS + 60)
        with patch("django.core.signing.time.time", return_value=fake_past):
            token = generate_otp_token(self.user)
        res = self.client.post("/api/auth/login/otp/", {
            "otp_token": token, "code": "000000",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_expired_setup_token_is_a_dead_link_on_setup(self):
        import time as time_module
        from unittest.mock import patch
        from api.views_2fa import SETUP_TOKEN_TTL_SECONDS
        fake_past = time_module.time() - (SETUP_TOKEN_TTL_SECONDS + 60)
        with patch("django.core.signing.time.time", return_value=fake_past):
            token = generate_setup_token(self.user)
        res = self.client.post(
            "/api/auth/me/2fa/setup/",
            HTTP_X_SETUP_TOKEN=token,
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "token_invalid")

    def test_garbage_otp_token_returns_400(self):
        res = self.client.post("/api/auth/login/otp/", {
            "otp_token": "xxx.yyy.zzz", "code": "000000",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_garbage_setup_token_is_a_dead_link_on_setup(self):
        res = self.client.post(
            "/api/auth/me/2fa/setup/",
            HTTP_X_SETUP_TOKEN="garbage",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "token_invalid")


class TwoFactorEdgeCasesTest(TestCase):
    """Other corners surfaced by the review."""

    def setUp(self):
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        self.client = APIClient()
        self.client.force_login(self.user)

    def test_status_when_2fa_disabled(self):
        res = self.client.get("/api/auth/me/2fa/status/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.data["enabled"])
        self.assertEqual(res.data["recovery_codes_remaining"], 0)
        self.assertFalse(res.data["tenant_required"])

    def test_disable_when_not_enabled_returns_400(self):
        res = self.client.post(
            "/api/auth/me/2fa/disable/",
            {"current_password": "testpass123", "code": "000000"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_totp_replay_within_window_blocked(self):
        # _verify_totp_atomic relies on django-otp persisting `last_t` after
        # a successful verify, under the row lock. Reusing the same 6-digit
        # code in a second login attempt within the same 30s window must
        # be rejected — otherwise an attacker who sniffed one code on the
        # network could replay it.
        device = TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        code = _current_totp(device)

        c1 = APIClient()
        token1 = generate_otp_token(self.user)
        res = c1.post(
            "/api/auth/login/otp/",
            {"otp_token": token1, "code": code}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)

        c2 = APIClient()
        token2 = generate_otp_token(self.user)
        res = c2.post(
            "/api/auth/login/otp/",
            {"otp_token": token2, "code": code}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_recovery_code_double_consume_sequential(self):
        # Set up: confirmed TOTP + one recovery code.
        TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        recovery = StaticDevice.objects.create(
            user=self.user, name="recovery", confirmed=True,
        )
        StaticToken.objects.create(device=recovery, token="ABCDEFGHJK")
        # First consume by login.
        c = APIClient()
        token = generate_otp_token(self.user)
        res = c.post("/api/auth/login/otp/", {
            "otp_token": token, "code": "ABCDEFGHJK",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        # Second use on a fresh login attempt MUST fail (token already
        # deleted by the first request).
        c2 = APIClient()
        token2 = generate_otp_token(self.user)
        res = c2.post("/api/auth/login/otp/", {
            "otp_token": token2, "code": "ABCDEFGHJK",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)


class TwoFactorTenantToggleTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme")
        self.owner = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            email="owner@example.com", password="x",
        )
        self.member = create_user_with_tenant(
            tenant=self.tenant,
            email="member@example.com", password="x",
        )
        self.client = APIClient()

    def test_owner_can_toggle(self):
        self.client.force_login(self.owner)
        res = self.client.patch(
            "/api/auth/me/tenant/require-2fa/",
            {"require_2fa": True}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.tenant.refresh_from_db()
        self.assertTrue(self.tenant.require_2fa)

    def test_non_owner_cannot_toggle(self):
        self.client.force_login(self.member)
        res = self.client.patch(
            "/api/auth/me/tenant/require-2fa/",
            {"require_2fa": True}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.tenant.refresh_from_db()
        self.assertFalse(self.tenant.require_2fa)

    def test_no_tenant_returns_404(self):
        loner = User.objects.create_user(email="loner@example.com", password="x")
        self.client.force_login(loner)
        res = self.client.patch(
            "/api/auth/me/tenant/require-2fa/",
            {"require_2fa": True}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)


class TwoFactorHijackBypassTest(TestCase):
    """Hijack acquire goes through Django's login() directly, bypassing
    our login_view's 2FA gate. Verify staff can still impersonate users
    even when the target has 2FA enabled."""

    def setUp(self):
        from django.test import Client
        self.staff = User.objects.create_user(
            email="staff@example.com", password="x",
            is_staff=True, is_superuser=True,
        )
        self.target = User.objects.create_user(
            email="target@example.com", password="x",
        )
        TOTPDevice.objects.create(user=self.target, name="default", confirmed=True)
        self.client = Client()

    def test_hijack_bypasses_2fa(self):
        self.client.force_login(self.staff)
        res = self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        self.assertIn(res.status_code, (200, 302))
        # Strong assertion: the session has _auth_user_id set IMMEDIATELY
        # to the target, with no OTP step in between (otherwise login_view's
        # gate would have intercepted and the session would still be the
        # staff's, not the target's).
        self.assertEqual(str(self.client.session.get("_auth_user_id")), str(self.target.pk))
        # And /me returns the target's data without prompting for OTP.
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["email"], "target@example.com")
        # The response is the regular user payload, not a 202 OTP challenge.
        self.assertNotIn("requires_otp", res.data)


class LoginOtpCodesTest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()
        self.user = User.objects.create_user(email="ada@example.com", password="testpass123")
        self.device = TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        self.client = APIClient()

    def _otp(self, code):
        return self.client.post("/api/auth/login/otp/", {
            "otp_token": generate_otp_token(self.user), "code": code,
        }, format="json")

    def test_wrong_code_has_a_code(self):
        res = self._otp("000000")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertEqual(res.data["code"], "invalid_otp")

    def test_axes_lock_stops_even_the_right_code(self):
        for _ in range(5):
            self._otp("000000")
        res = self._otp(_current_totp(self.device))
        self.assertEqual(res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(res.data["code"], "locked")
        self.assertIsNone(self.client.session.get("_auth_user_id"))

    def test_successful_otp_login_verifies_the_session(self):
        res = self._otp(_current_totp(self.device))
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(self.client.session.get("otp_device_id"), self.device.persistent_id)


ACTIVATION_LINK = re.compile(r"/2fa/activate#token=(\S+)")


class StaffFirstDeviceEmailActivationTest(TestCase):
    """A staff/superuser's first TOTP device only becomes active from an
    emailed link: confirm returns 202 and leaves the device pending."""

    def setUp(self):
        from axes.utils import reset as axes_reset
        from django.core import mail

        from django.core.cache import cache

        axes_reset()
        cache.clear()
        mail.outbox = []
        self.staff = User.objects.create_user(email="staff@example.com", password="testpass123", is_staff=True)
        self.root = User.objects.create_user(
            email="root@example.com", password="testpass123", is_superuser=True, is_staff=False,
        )

    def _setup_and_confirm(self, user, *, setup_token=None):
        client = APIClient()
        headers = {}
        if setup_token:
            headers["HTTP_X_SETUP_TOKEN"] = setup_token
        else:
            client.force_login(user)
        res = client.post("/api/auth/me/2fa/setup/", **headers)
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        device = TOTPDevice.objects.get(user=user, confirmed=False)
        body = {"code": _current_totp(device)}
        if not setup_token:
            # From a session, activating 2FA re-authenticates (api.reauth).
            body["current_password"] = "testpass123"
        res = client.post("/api/auth/me/2fa/confirm/", body, format="json", **headers)
        return client, res, device

    def _last_token(self):
        from django.core import mail

        return ACTIVATION_LINK.search(mail.outbox[-1].body).group(1)

    def _activate(self, token):
        return APIClient().post("/api/auth/2fa/activate/", {"token": token}, format="json")

    def _assert_mail_sent_and_pending(self, res, device):
        from django.core import mail

        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        self.assertEqual(res.data["code"], "staff_2fa_email_sent")
        self.assertNotIn("recovery_codes", res.data)
        device.refresh_from_db()
        self.assertFalse(device.confirmed)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("/2fa/activate#token=", mail.outbox[0].body)

    def test_session_confirm_sends_activation_mail(self):
        for user in (self.staff, self.root):
            from django.core import mail

            mail.outbox = []
            with self.subTest(user=user.email):
                _, res, device = self._setup_and_confirm(user)
                self._assert_mail_sent_and_pending(res, device)

    def test_setup_token_confirm_sends_mail_and_does_not_log_in(self):
        for user in (self.staff, self.root):
            from django.core import mail

            mail.outbox = []
            with self.subTest(user=user.email):
                client, res, device = self._setup_and_confirm(user, setup_token=generate_setup_token(user))
                self._assert_mail_sent_and_pending(res, device)
                self.assertNotIn("user", res.data)
                self.assertIsNone(client.session.get("_auth_user_id"))

    def test_activation_link_confirms_device_once(self):
        _, _, device = self._setup_and_confirm(self.staff)
        token = self._last_token()
        res = self._activate(token)
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        device.refresh_from_db()
        self.assertTrue(device.confirmed)
        self.assertTrue(StaticDevice.objects.filter(user=self.staff, confirmed=True).exists())
        again = self._activate(token)
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(again.data["code"], "token_invalid")

    def test_link_for_a_replaced_device_is_rejected(self):
        self._setup_and_confirm(self.root)
        old_token = self._last_token()
        _, _, new_device = self._setup_and_confirm(self.root)
        res = self._activate(old_token)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "token_invalid")
        new_device.refresh_from_db()
        self.assertFalse(new_device.confirmed)
        self.assertEqual(self._activate(self._last_token()).status_code, status.HTTP_200_OK)

    def test_inactive_user_cannot_activate(self):
        _, _, device = self._setup_and_confirm(self.staff)
        token = self._last_token()
        User.objects.filter(pk=self.staff.pk).update(is_active=False)
        res = self._activate(token)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        device.refresh_from_db()
        self.assertFalse(device.confirmed)

    def test_garbage_and_non_string_tokens(self):
        for token in ("garbage", "a:b:c", 123, ["x"], None):
            with self.subTest(token=token):
                res = self._activate(token)
                self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertEqual(res.data["code"], "token_invalid")

    def test_regular_user_confirm_is_unchanged(self):
        from django.core import mail

        regular = User.objects.create_user(email="ada@example.com", password="testpass123")
        _, res, device = self._setup_and_confirm(regular)
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        device.refresh_from_db()
        self.assertTrue(device.confirmed)
        self.assertEqual(mail.outbox, [])


    def test_activation_mail_shows_where_the_setup_came_from(self):
        from django.core import mail

        self._setup_and_confirm(self.staff)
        body = mail.outbox[-1].body
        self.assertIn("When:", body)
        self.assertIn("127.0.0.1", body)

    def test_preview_returns_context_without_confirming(self):
        _, _, device = self._setup_and_confirm(self.staff)
        token = self._last_token()
        res = APIClient().post("/api/auth/2fa/activate/", {"token": token, "preview": True}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(res.data["email"], "staff@example.com")
        self.assertIsInstance(res.data["requested_at"], int)
        self.assertEqual(res.data["ip"], "127.0.0.1")
        self.assertIn("user_agent", res.data)
        self.assertNotIn("recovery_codes", res.data)
        device.refresh_from_db()
        self.assertFalse(device.confirmed)
        res = self._activate(token)
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        device.refresh_from_db()
        self.assertTrue(device.confirmed)

    def test_activation_refused_when_a_device_is_already_confirmed(self):
        _, _, device = self._setup_and_confirm(self.root)
        token = self._last_token()
        TOTPDevice.objects.create(user=self.root, name="other", confirmed=True)
        for body in ({"token": token, "preview": True}, {"token": token}):
            with self.subTest(body=body):
                res = APIClient().post("/api/auth/2fa/activate/", body, format="json")
                self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertEqual(res.data["code"], "token_invalid")
        device.refresh_from_db()
        self.assertFalse(device.confirmed)

    def test_activation_mails_are_capped_per_hour(self):
        from django.core import mail

        from api.views_2fa import ACTIVATION_MAILS_PER_HOUR

        for _ in range(ACTIVATION_MAILS_PER_HOUR):
            _, res, _ = self._setup_and_confirm(self.staff)
            self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        _, res, device = self._setup_and_confirm(self.staff)
        self.assertEqual(res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(res.data["code"], "activation_limit")
        self.assertEqual(len(mail.outbox), ACTIVATION_MAILS_PER_HOUR)
        device.refresh_from_db()
        self.assertFalse(device.confirmed)

class SingleUseTokensTest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()

    def test_otp_token_works_once(self):
        user = User.objects.create_user(email="ada@example.com", password="testpass123")
        device = TOTPDevice.objects.create(user=user, name="default", confirmed=True)
        token = generate_otp_token(user)
        res = APIClient().post("/api/auth/login/otp/", {"otp_token": token, "code": _current_totp(device)}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        # Let the same code verify again so only the token can fail.
        TOTPDevice.objects.filter(pk=device.pk).update(last_t=-1)
        client = APIClient()
        res = client.post("/api/auth/login/otp/", {"otp_token": token, "code": _current_totp(device)}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "token_invalid")
        self.assertIsNone(client.session.get("_auth_user_id"))

    def test_setup_token_works_once(self):
        tenant = Tenant.objects.create(name="Acme", require_2fa=True)
        user = create_user_with_tenant(tenant=tenant, email="ada@example.com", password="testpass123")
        token = generate_setup_token(user)
        client = APIClient()
        client.post("/api/auth/me/2fa/setup/", HTTP_X_SETUP_TOKEN=token)
        device = TOTPDevice.objects.get(user=user, confirmed=False)
        res = client.post(
            "/api/auth/me/2fa/confirm/", {"code": _current_totp(device)}, format="json", HTTP_X_SETUP_TOKEN=token,
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        # Replay from a fresh client: a dead setup link, not a session error.
        replay = APIClient()
        res = replay.post("/api/auth/me/2fa/setup/", HTTP_X_SETUP_TOKEN=token)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "token_invalid")
        res = replay.post(
            "/api/auth/me/2fa/confirm/", {"code": _current_totp(device)}, format="json", HTTP_X_SETUP_TOKEN=token,
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "token_invalid")
        self.assertIsNone(replay.session.get("_auth_user_id"))

    def test_consume_token_is_atomic_single_use(self):
        from django.core.cache import cache

        from api.views_2fa import SETUP_TOKEN_SALT, SETUP_TOKEN_TTL_SECONDS, _consume_token

        cache.clear()
        user = User.objects.create_user(email="ada@example.com", password="testpass123")
        token = generate_setup_token(user)
        self.assertTrue(_consume_token(token, SETUP_TOKEN_SALT, SETUP_TOKEN_TTL_SECONDS))
        self.assertFalse(_consume_token(token, SETUP_TOKEN_SALT, SETUP_TOKEN_TTL_SECONDS))
        self.assertFalse(_consume_token("garbage", SETUP_TOKEN_SALT, SETUP_TOKEN_TTL_SECONDS))


@override_settings(STAFF_REQUIRE_2FA=True)
class SuperuserWithoutStaffFlagRequires2FATest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()
        self.root = User.objects.create_user(
            email="root@example.com", password="testpass123", is_superuser=True, is_staff=False,
        )

    def test_password_login_forces_setup(self):
        client = APIClient()
        res = client.post("/api/auth/login/", {"email": "root@example.com", "password": "testpass123"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        self.assertTrue(res.data["requires_2fa_setup"])
        self.assertTrue(res.data["setup_token"])
        self.assertIsNone(client.session.get("_auth_user_id"))

    def test_status_reports_staff_required(self):
        client = APIClient()
        client.force_login(self.root)
        res = client.get("/api/auth/me/2fa/status/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertTrue(res.data["staff_required"])


class CurrentPasswordInvalidCodeTest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()
        self.user = User.objects.create_user(email="ada@example.com", password="testpass123")
        self.device = TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        self.client = APIClient()
        self.client.force_login(self.user)

    def test_disable(self):
        res = self.client.post(
            "/api/auth/me/2fa/disable/",
            {"current_password": "wrong", "code": _current_totp(self.device)}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "current_password_invalid")

    def test_regenerate_codes(self):
        res = self.client.post(
            "/api/auth/me/2fa/regenerate-codes/", {"current_password": "wrong", "code": "000000"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "current_password_invalid")

    def test_change_password(self):
        res = self.client.post("/api/auth/change-password/", {
            "current_password": "wrong", "new_password": "Xk9!pQ2#vLm7", "confirm_password": "Xk9!pQ2#vLm7",
        }, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "current_password_invalid")


class TwoFactorErrorCodesTest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()

    def test_confirm_without_pending_device(self):
        user = User.objects.create_user(email="ada@example.com", password="testpass123")
        client = APIClient()
        client.force_login(user)
        res = client.post(
            "/api/auth/me/2fa/confirm/", {"code": "123456", "current_password": "testpass123"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "setup_not_started")

    def test_pending_invite_confirm_with_invalid_setup_token(self):
        res = APIClient().post(
            "/api/team/pending-invite/2fa-confirm/", {"setup_token": "nope", "code": "123456"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "token_invalid")


class ReauthAxesBudgetTest(TestCase):
    """Wrong passwords / codes inside a session feed the axes lockout."""

    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()
        self.user = User.objects.create_user(email="ada@example.com", password="testpass123")
        self.device = TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)

    def _assert_locks_after_five(self, post):
        # The 5th failure is answered by the axes lockout itself; later
        # requests are refused before checking anything.
        for _ in range(4):
            res = post()
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        for _ in range(2):
            res = post()
            self.assertEqual(res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
            self.assertEqual(res.json()["code"], "locked")

    def test_fifth_wrong_login_otp_is_locked(self):
        client = APIClient()
        for i in range(5):
            res = client.post("/api/auth/login/otp/", {
                "otp_token": generate_otp_token(self.user), "code": "000000",
            }, format="json")
            expected = status.HTTP_429_TOO_MANY_REQUESTS if i == 4 else status.HTTP_401_UNAUTHORIZED
            self.assertEqual(res.status_code, expected, res.content)
        self.assertEqual(res.json()["code"], "locked")

    def test_email_change_wrong_password(self):
        client = APIClient()
        client.force_login(self.user)
        self._assert_locks_after_five(lambda: client.post("/api/auth/me/email/", {
            "current_password": "wrong", "otp_code": "000000", "new_email": "new@example.com",
        }, format="json"))

    def test_regenerate_codes_wrong_password(self):
        client = APIClient()
        client.force_login(self.user)
        self._assert_locks_after_five(lambda: client.post(
            "/api/auth/me/2fa/regenerate-codes/", {"current_password": "wrong", "code": "000000"}, format="json",
        ))


def _make_stale(client):
    import time

    session = client.session
    session["auth_time"] = int(time.time()) - 11 * 60
    session.save()


def _reset_device(device):
    """Clear django-otp's failure throttle and replay guard so the same
    window's code can be presented again in one test."""
    TOTPDevice.objects.filter(pk=device.pk).update(
        throttling_failure_count=0, throttling_failure_timestamp=None, last_t=-1,
    )
    device.refresh_from_db()


class ReauthRuleTest(TestCase):
    """One re-authentication rule: a password every time when the account
    has one; otherwise a login in the last 10 minutes, which a 2FA code
    never replaces."""

    def setUp(self):
        from axes.utils import reset as axes_reset
        from django.core.cache import cache

        axes_reset()
        cache.clear()
        self.client = APIClient()

    def _passwordless(self, *, with_2fa=False):
        user = User.objects.create_user(email="google@example.com")
        user.set_unusable_password()
        user.save()
        device = TOTPDevice.objects.create(user=user, name="default", confirmed=True) if with_2fa else None
        self.client.force_login(user)
        return user, device

    def _assert_reauth(self, res):
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN, res.content)
        self.assertEqual(res.data["code"], "reauth_required")

    # Chain A: stale passwordless session can't enroll 2FA (and then use it).
    # /setup/ only creates a pending secret; the re-authentication is in /confirm/.
    def test_passwordless_stale_session_can_setup_but_not_confirm(self):
        user, _ = self._passwordless()
        _make_stale(self.client)
        self.assertEqual(self.client.post("/api/auth/me/2fa/setup/").status_code, status.HTTP_200_OK)
        device = TOTPDevice.objects.get(user=user, confirmed=False)
        self._assert_reauth(self.client.post("/api/auth/me/2fa/confirm/", {"code": _current_totp(device)}, format="json"))
        device.refresh_from_db()
        self.assertFalse(device.confirmed)
        self._assert_reauth(self.client.post("/api/auth/me/email/", {"new_email": "evil@example.com"}, format="json"))

    def test_passwordless_fresh_login_can_setup_and_confirm(self):
        user, _ = self._passwordless()
        self.assertEqual(self.client.post("/api/auth/me/2fa/setup/").status_code, status.HTTP_200_OK)
        device = TOTPDevice.objects.get(user=user, confirmed=False)
        res = self.client.post("/api/auth/me/2fa/confirm/", {"code": _current_totp(device)}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)

    # Chain B: a valid 2FA code doesn't stand in for a recent login.
    def test_passwordless_2fa_stale_session_needs_a_login_despite_codes(self):
        user, device = self._passwordless(with_2fa=True)
        static = StaticDevice.objects.create(user=user, name="recovery", confirmed=True)
        StaticToken.objects.create(device=static, token="ABCDEFGHJK")
        _make_stale(self.client)
        self._assert_reauth(self.client.post(
            "/api/auth/me/2fa/regenerate-codes/", {"code": _current_totp(device)}, format="json",
        ))
        for otp_code in (_current_totp(device), "ABCDEFGHJK"):
            with self.subTest(otp_code=otp_code):
                self._assert_reauth(self.client.post(
                    "/api/auth/me/email/", {"new_email": "evil@example.com", "otp_code": otp_code}, format="json",
                ))
        self.assertTrue(StaticToken.objects.filter(device=static, token="ABCDEFGHJK").exists())

    def test_passwordless_2fa_fresh_login_with_totp_succeeds(self):
        user, device = self._passwordless(with_2fa=True)
        res = self.client.post("/api/auth/me/2fa/regenerate-codes/", {"code": _current_totp(device)}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        _reset_device(device)
        res = self.client.post(
            "/api/auth/me/email/", {"new_email": "new@example.com", "otp_code": _current_totp(device)}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)

    def test_passwordless_2fa_stale_session_cannot_disable(self):
        _, device = self._passwordless(with_2fa=True)
        _make_stale(self.client)
        self._assert_reauth(self.client.post("/api/auth/me/2fa/disable/", {"code": _current_totp(device)}, format="json"))
        self.assertTrue(TOTPDevice.objects.filter(pk=device.pk, confirmed=True).exists())


class RegenerateCodesStepUpTest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()
        self.user = User.objects.create_user(email="ada@example.com", password="testpass123")
        self.device = TOTPDevice.objects.create(user=self.user, name="default", confirmed=True)
        static = StaticDevice.objects.create(user=self.user, name="recovery", confirmed=True)
        StaticToken.objects.create(device=static, token="ABCDEFGHJK")
        self.client = APIClient()
        self.client.force_login(self.user)

    def _post(self, **body):
        return self.client.post("/api/auth/me/2fa/regenerate-codes/", {"current_password": "testpass123", **body}, format="json")

    def test_password_without_code_is_required(self):
        res = self._post()
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "required")
        self.assertIn("otp_code", res.data)

    def test_recovery_code_is_not_accepted(self):
        res = self._post(code="ABCDEFGHJK")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "invalid_otp")
        self.assertTrue(StaticToken.objects.filter(token="ABCDEFGHJK").exists())

    def test_password_and_totp_succeed(self):
        res = self._post(code=_current_totp(self.device))
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        self.assertFalse(StaticToken.objects.filter(token="ABCDEFGHJK").exists())


class TwoFactorDisableCodesTest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()

    def test_tenant_requires_2fa(self):
        tenant = Tenant.objects.create(name="Acme", require_2fa=True)
        user = create_user_with_tenant(tenant=tenant, email="ada@example.com", password="testpass123")
        device = TOTPDevice.objects.create(user=user, name="default", confirmed=True)
        client = APIClient()
        client.force_login(user)
        res = client.post(
            "/api/auth/me/2fa/disable/", {"current_password": "testpass123", "code": _current_totp(device)}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "tenant_2fa_required")

    def test_not_enabled(self):
        user = User.objects.create_user(email="ada@example.com", password="testpass123")
        client = APIClient()
        client.force_login(user)
        res = client.post("/api/auth/me/2fa/disable/", {"current_password": "testpass123", "code": "123456"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "two_factor_not_enabled")


class TwoFactorSetupCodesTest(TestCase):
    def setUp(self):
        from axes.utils import reset as axes_reset
        from django.core.cache import cache

        axes_reset()
        cache.clear()

    def test_already_enabled(self):
        user = User.objects.create_user(email="ada@example.com", password="testpass123")
        TOTPDevice.objects.create(user=user, name="default", confirmed=True)
        client = APIClient()
        client.force_login(user)
        res = client.post("/api/auth/me/2fa/setup/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "two_factor_already_enabled")

    def test_staff_setups_are_capped_per_hour(self):
        from api.views_2fa import PLATFORM_SETUPS_PER_HOUR

        staff = User.objects.create_user(email="staff@example.com", password="testpass123", is_staff=True)
        client = APIClient()
        client.force_login(staff)
        for _ in range(PLATFORM_SETUPS_PER_HOUR):
            self.assertEqual(client.post("/api/auth/me/2fa/setup/").status_code, status.HTTP_200_OK)
        pending = TOTPDevice.objects.get(user=staff, confirmed=False)
        res = client.post("/api/auth/me/2fa/setup/")
        self.assertEqual(res.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(res.data["code"], "activation_limit")
        # The pending device (and its activation link) is left alone.
        self.assertTrue(TOTPDevice.objects.filter(pk=pending.pk).exists())

    def test_regular_user_setups_are_not_capped(self):
        from api.views_2fa import PLATFORM_SETUPS_PER_HOUR

        user = User.objects.create_user(email="ada@example.com", password="testpass123")
        client = APIClient()
        client.force_login(user)
        for _ in range(PLATFORM_SETUPS_PER_HOUR + 1):
            self.assertEqual(client.post("/api/auth/me/2fa/setup/").status_code, status.HTTP_200_OK)


class SessionConfirmReauthChainTest(TestCase):
    """Attack chain: a stolen session of a password account enrols its own
    authenticator (locking the owner out at the next login). /setup/ only
    creates a pending secret; /confirm/ needs the current password."""

    def setUp(self):
        from axes.utils import reset as axes_reset
        from django.core.cache import cache

        axes_reset()
        cache.clear()
        self.user = User.objects.create_user(email="ada@example.com", password="testpass123")
        self.client = APIClient()
        self.client.force_login(self.user)

    def _confirm(self, device, **extra):
        return self.client.post(
            "/api/auth/me/2fa/confirm/", {"code": _current_totp(device), **extra}, format="json",
        )

    def test_password_account_needs_password_to_confirm(self):
        res = self.client.post("/api/auth/me/2fa/setup/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        device = TOTPDevice.objects.get(user=self.user, confirmed=False)

        res = self._confirm(device)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "required")
        self.assertIn("current_password", res.data)
        device.refresh_from_db()
        self.assertFalse(device.confirmed)

        _reset_device(device)
        res = self._confirm(device, current_password="wrong")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "current_password_invalid")
        device.refresh_from_db()
        self.assertFalse(device.confirmed)
        self.assertFalse(StaticDevice.objects.filter(user=self.user, confirmed=True).exists())

        _reset_device(device)
        res = self._confirm(device, current_password="testpass123")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)
        device.refresh_from_db()
        self.assertTrue(device.confirmed)

    def test_passwordless_stale_session_cannot_confirm(self):
        user = User.objects.create_user(email="google@example.com")
        user.set_unusable_password()
        user.save()
        client = APIClient()
        client.force_login(user)
        _make_stale(client)
        self.assertEqual(client.post("/api/auth/me/2fa/setup/").status_code, status.HTTP_200_OK)
        device = TOTPDevice.objects.get(user=user, confirmed=False)
        res = client.post("/api/auth/me/2fa/confirm/", {"code": _current_totp(device)}, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN, res.content)
        self.assertEqual(res.data["code"], "reauth_required")
        device.refresh_from_db()
        self.assertFalse(device.confirmed)


class TenantRequire2FAReauthTest(TestCase):
    """Turning a tenant's 2FA requirement off re-authenticates the owner;
    turning it on doesn't."""

    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()
        self.tenant = Tenant.objects.create(name="Acme", require_2fa=True)
        self.owner = create_user_with_tenant(
            tenant=self.tenant, is_owner=True, email="owner@example.com", password="testpass123",
        )
        self.client = APIClient()
        self.client.force_login(self.owner)

    def _patch(self, **body):
        return self.client.patch("/api/auth/me/tenant/require-2fa/", body, format="json")

    def test_turning_off_without_password_is_refused(self):
        res = self._patch(require_2fa=False)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "required")
        self.tenant.refresh_from_db()
        self.assertTrue(self.tenant.require_2fa)

    def test_turning_off_with_wrong_password_is_refused(self):
        res = self._patch(require_2fa=False, current_password="wrong")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["code"], "current_password_invalid")
        self.tenant.refresh_from_db()
        self.assertTrue(self.tenant.require_2fa)

    def test_turning_off_with_password_succeeds(self):
        res = self._patch(require_2fa=False, current_password="testpass123")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.tenant.refresh_from_db()
        self.assertFalse(self.tenant.require_2fa)

    def test_turning_on_needs_no_password(self):
        Tenant.objects.filter(pk=self.tenant.pk).update(require_2fa=False)
        res = self._patch(require_2fa=True)
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.tenant.refresh_from_db()
        self.assertTrue(self.tenant.require_2fa)
