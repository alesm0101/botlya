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
        _did_authenticate_by_email=None,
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
        self.assertIn("error=social_hijacked", location)

    def test_missing_or_unknown_email_goes_back_to_spa(self):
        self.assertIn("error=not_invited", self._redirect(_request(), _sociallogin(email="")))
        self.assertIn("error=not_invited", self._redirect(_request(), _sociallogin(email="nobody@example.com")))

    def test_known_email_not_matched_by_allauth_is_unverified(self):
        # allauth only links by verified Google emails; a known email it did
        # not match must not end on allauth's HTML "signup closed" page.
        User.objects.create_user(email="a@example.com", password="x")
        self.assertIn("error=social_unverified", self._redirect(_request(), _sociallogin(email="a@example.com")))

    def test_email_match_on_a_secondary_address_is_refused(self):
        # Attacker parked the victim's email as a pending address on their own
        # account; allauth resolved by email to the attacker -> refuse.
        attacker = User.objects.create_user(email="attacker@example.com", password="x")
        sociallogin = _sociallogin(existing=True, user=attacker)
        sociallogin._did_authenticate_by_email = "victim@example.com"
        self.assertIn("error=not_invited", self._redirect(_request(), sociallogin))

    def test_inactive_user_is_refused_before_the_2fa_gate(self):
        user = User.objects.create_user(email="a@example.com", password="x", is_active=False)
        TOTPDevice.objects.create(user=user, name="phone", confirmed=True)
        location = self._redirect(_request(), _sociallogin(existing=True, user=user))
        self.assertIn("error=inactive", location)
        self.assertNotIn("otp_token", location)

    def test_can_authenticate_by_email_only_for_primary_emails(self):
        from allauth.account.models import EmailAddress

        attacker = User.objects.create_user(email="attacker@example.com", password="x")
        EmailAddress.objects.create(user=attacker, email="victim@example.com", verified=False, primary=False)
        self.assertFalse(self.adapter.can_authenticate_by_email(None, "victim@example.com"))
        self.assertTrue(self.adapter.can_authenticate_by_email(None, "attacker@example.com"))

    def test_2fa_gate_uses_the_linked_user_not_the_google_email(self):
        # The Google account is already linked to `victim` (who has 2FA);
        # its email belongs to someone else without 2FA.
        victim = User.objects.create_user(email="victim@example.com", password="x")
        TOTPDevice.objects.create(user=victim, name="phone", confirmed=True)
        User.objects.create_user(email="attacker@example.com", password="x")
        sociallogin = _sociallogin(existing=True, user=victim)
        location = self._redirect(_request(), sociallogin)
        # Fragment, not query string: the token never reaches access logs.
        self.assertIn("/login#otp_token=", location)
        self.assertNotIn("?otp_token=", location)

    @override_settings(STAFF_REQUIRE_2FA=True)
    def test_forced_setup_redirect_uses_a_fragment(self):
        staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        location = self._redirect(_request(), _sociallogin(existing=True, user=staff))
        self.assertIn("/login#setup_token=", location)
        self.assertNotIn("?setup_token=", location)

    def test_plain_login_without_2fa_passes(self):
        user = User.objects.create_user(email="a@example.com", password="x")
        sociallogin = _sociallogin(existing=True, user=user)
        sociallogin._did_authenticate_by_email = "a@example.com"
        self.adapter.pre_social_login(_request(), sociallogin)  # no raise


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


class ReleasePendingClaimsTest(TestCase):
    def test_other_users_pending_claims_are_dropped_when_email_gets_an_owner(self):
        from allauth.account.models import EmailAddress

        from accounts.emails import sync_primary_email_address

        attacker = User.objects.create_user(email="attacker@example.com", password="x")
        EmailAddress.objects.create(user=attacker, email="victim@example.com", verified=False, primary=False)
        victim = User.objects.create_user(email="victim@example.com", password="x")
        sync_primary_email_address(victim)
        self.assertFalse(EmailAddress.objects.filter(user=attacker, email="victim@example.com").exists())


class SocialLoginLookupIntegrationTest(TestCase):
    """Real allauth `SocialLogin.lookup()` + our `pre_social_login`, no fakes."""

    def setUp(self):
        self.adapter = BotlyaSocialAccountAdapter()

    def _google_login(self, email):
        from allauth.account.models import EmailAddress
        from allauth.socialaccount.models import SocialAccount, SocialLogin

        sociallogin = SocialLogin(
            user=User(email=email),
            account=SocialAccount(provider="google", uid="google-uid-1", extra_data={"email": email}),
            email_addresses=[EmailAddress(email=email, verified=True, primary=True)],
        )
        sociallogin.state = {"process": "login"}
        sociallogin.lookup()
        return sociallogin

    def test_verified_google_email_resolves_to_the_owner(self):
        from accounts.emails import sync_primary_email_address

        user = User.objects.create_user(email="ada@example.com", password="x")
        sync_primary_email_address(user)
        sociallogin = self._google_login("ada@example.com")
        self.assertTrue(sociallogin.is_existing)
        self.assertEqual(sociallogin.user, user)
        self.adapter.pre_social_login(_request(), sociallogin)  # no raise

    def test_email_only_parked_unverified_never_logs_into_the_parker(self):
        from allauth.account.models import EmailAddress

        attacker = User.objects.create_user(email="attacker@example.com", password="x")
        EmailAddress.objects.create(user=attacker, email="victim@example.com", verified=False, primary=False)
        sociallogin = self._google_login("victim@example.com")
        self.assertNotEqual(sociallogin.user.pk, attacker.pk)
        with self.assertRaises(ImmediateHttpResponse) as ctx:
            self.adapter.pre_social_login(_request(), sociallogin)
        self.assertIn("error=not_invited", ctx.exception.response["Location"])


class ClientIpTest(TestCase):
    def _request(self, xff="", remote="10.0.0.1"):
        request = RequestFactory().get("/")
        request.META["REMOTE_ADDR"] = remote
        if xff:
            request.META["HTTP_X_FORWARDED_FOR"] = xff
        return request

    @override_settings(TRUST_X_FORWARDED_FOR=True, DRF_NUM_PROXIES=1)
    def test_takes_the_right_most_hop_behind_one_proxy(self):
        from core.client_ip import client_ip

        # Client forged "1.1.1.1"; the proxy appended the real client 203.0.113.9.
        self.assertEqual(client_ip(self._request("1.1.1.1, 203.0.113.9")), "203.0.113.9")

    @override_settings(TRUST_X_FORWARDED_FOR=False, DRF_NUM_PROXIES=0)
    def test_ignores_forwarded_header_without_a_proxy(self):
        from core.client_ip import client_ip

        self.assertEqual(client_ip(self._request("1.1.1.1")), "10.0.0.1")

    @override_settings(TRUST_X_FORWARDED_FOR=True, DRF_NUM_PROXIES=2)
    def test_two_proxies_follow_drfs_min_rule(self):
        from core.client_ip import client_ip

        # Fewer hops than proxies: DRF's `-min(n, len)` takes the only one.
        self.assertEqual(client_ip(self._request("203.0.113.9")), "203.0.113.9")
        self.assertEqual(client_ip(self._request("1.1.1.1, 203.0.113.9, 10.0.0.2")), "203.0.113.9")
        self.assertEqual(client_ip(self._request()), "10.0.0.1")

    def test_axes_uses_the_project_helper(self):
        from django.conf import settings

        self.assertEqual(settings.AXES_CLIENT_IP_CALLABLE, "core.client_ip.axes_client_ip")


class Verify2FATokenInactiveTest(TestCase):
    def test_inactive_user_token_is_rejected(self):
        from api import views_2fa

        user = User.objects.create_user(email="a@example.com", password="x")
        token = views_2fa.generate_otp_token(user)
        self.assertEqual(views_2fa._verify_token(token, views_2fa.OTP_TOKEN_SALT), user)
        User.objects.filter(pk=user.pk).update(is_active=False)
        self.assertIsNone(views_2fa._verify_token(token, views_2fa.OTP_TOKEN_SALT))
