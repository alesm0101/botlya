import re

from django_otp.oath import totp
from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
from django_otp.plugins.otp_totp.models import TOTPDevice
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from api.views_2fa import generate_otp_token, generate_setup_token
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
        res = self.client.post("/api/auth/me/2fa/confirm/", {"code": "000000"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("code", res.data)

    def test_confirm_with_right_code_returns_recovery_codes(self):
        self.client.post("/api/auth/me/2fa/setup/")
        device = TOTPDevice.objects.get(user=self.user, confirmed=False)
        res = self.client.post(
            "/api/auth/me/2fa/confirm/",
            {"code": _current_totp(device)}, format="json",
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
        self.client.post(
            "/api/auth/me/2fa/confirm/",
            {"code": _current_totp(device)}, format="json",
        )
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
        tenant = Tenant.objects.create(name="Acme", require_2fa=True)
        self.user.tenant = tenant
        self.user.save(update_fields=["tenant"])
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
        res = self.client.post(
            "/api/auth/me/2fa/regenerate-codes/",
            {"current_password": "testpass123"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(len(res.data["recovery_codes"]), 10)


class TwoFactorTenantEnforcementTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme", require_2fa=True)
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123", tenant=self.tenant,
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


class TwoFactorTenantToggleTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme")
        self.owner = User.objects.create_user(
            email="owner@example.com", password="x",
            tenant=self.tenant, is_tenant_owner=True,
        )
        self.member = User.objects.create_user(
            email="member@example.com", password="x", tenant=self.tenant,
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
        # We're now logged in as the target without ever hitting the OTP step.
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["email"], "target@example.com")
