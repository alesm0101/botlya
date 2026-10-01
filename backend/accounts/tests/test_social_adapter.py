from types import SimpleNamespace

from allauth.core.exceptions import ImmediateHttpResponse
from django.test import RequestFactory, TestCase, override_settings
from django_otp.plugins.otp_totp.models import TOTPDevice

from accounts.adapter import BotlyaSocialAccountAdapter
from accounts.models import User


def _request(hijacked=False):
    request = RequestFactory().get("/accounts/google/login/callback/")
    request.session = {"hijack_history": ["staff-id"]} if hijacked else {}
    return request


def _sociallogin(*, process="login", user=None, email="", existing=False):
    return SimpleNamespace(
        state={"process": process},
        is_existing=existing,
        user=user if user is not None else User(email=email),
    )


class PreSocialLoginTest(TestCase):
    """Google OAuth may only *log in*: never connect a Google account to the
    current session (identity change), never from an impersonated session,
    and the 2FA gate applies to the user actually being logged in."""

    def setUp(self):
        self.adapter = BotlyaSocialAccountAdapter()

    def _redirect(self, request, sociallogin):
        with self.assertRaises(ImmediateHttpResponse) as ctx:
            self.adapter.pre_social_login(request, sociallogin)
        return ctx.exception.response["Location"]

    def test_connect_process_is_refused(self):
        User.objects.create_user(email="a@example.com", password="x")
        location = self._redirect(_request(), _sociallogin(process="connect", email="a@example.com"))
        self.assertIn("error=social_error", location)

    def test_hijacked_session_is_refused(self):
        User.objects.create_user(email="a@example.com", password="x")
        location = self._redirect(_request(hijacked=True), _sociallogin(email="a@example.com"))
        self.assertIn("error=social_error", location)

    def test_missing_or_unknown_email_goes_back_to_spa(self):
        self.assertIn("error=not_invited", self._redirect(_request(), _sociallogin(email="")))
        self.assertIn("error=not_invited", self._redirect(_request(), _sociallogin(email="nobody@example.com")))

    def test_2fa_gate_uses_the_linked_user_not_the_google_email(self):
        # The Google account is already linked to `victim` (who has 2FA);
        # its email belongs to someone else without 2FA.
        victim = User.objects.create_user(email="victim@example.com", password="x")
        TOTPDevice.objects.create(user=victim, name="phone", confirmed=True)
        User.objects.create_user(email="attacker@example.com", password="x")
        sociallogin = _sociallogin(existing=True, user=victim)
        self.assertIn("otp_token=", self._redirect(_request(), sociallogin))

    def test_plain_login_without_2fa_passes(self):
        User.objects.create_user(email="a@example.com", password="x")
        self.adapter.pre_social_login(_request(), _sociallogin(email="a@example.com"))  # no raise


class OAuthErrorRedirectTest(TestCase):
    def test_errors_return_to_the_spa_login(self):
        from allauth.socialaccount.providers.base.constants import AuthError

        adapter = BotlyaSocialAccountAdapter()
        for error, code in ((AuthError.CANCELLED, "social_cancelled"), (AuthError.UNKNOWN, "social_error")):
            with self.assertRaises(ImmediateHttpResponse) as ctx:
                adapter.on_authentication_error(_request(), None, error=error)
            self.assertIn(f"error={code}", ctx.exception.response["Location"])


class StaffTwoFactorTest(TestCase):
    @override_settings(STAFF_REQUIRE_2FA=True)
    def test_hijack_requires_staff_2fa_and_staff_must_enroll(self):
        from api.views_2fa import _user_must_setup_2fa
        from core.hijack import can_hijack

        staff = User.objects.create_user(email="s@example.com", password="x", is_staff=True)
        target = User.objects.create_user(email="t@example.com", password="x")
        self.assertTrue(_user_must_setup_2fa(staff))
        self.assertFalse(can_hijack(hijacker=staff, hijacked=target))
        TOTPDevice.objects.create(user=staff, name="phone", confirmed=True)
        self.assertTrue(can_hijack(hijacker=staff, hijacked=target))

    @override_settings(STAFF_REQUIRE_2FA=False)
    def test_dev_mode_keeps_plain_hijack(self):
        from core.hijack import can_hijack

        staff = User.objects.create_user(email="s@example.com", password="x", is_staff=True)
        target = User.objects.create_user(email="t@example.com", password="x")
        self.assertTrue(can_hijack(hijacker=staff, hijacked=target))
