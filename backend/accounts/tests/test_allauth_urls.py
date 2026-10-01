from django.conf import settings
from django.test import TestCase


class AllauthHtmlPagesNotExposedTest(TestCase):
    """allauth's HTML account UI bypasses the SPA rules (2FA gate,
    invite-only signup, hijack guard). Only Google OAuth is mounted."""

    def test_account_pages_are_gone(self):
        for path in (
            "/accounts/email/", "/accounts/password/set/", "/accounts/password/change/",
            "/accounts/password/reset/", "/accounts/3rdparty/", "/accounts/social/connections/",
        ):
            self.assertEqual(self.client.get(path).status_code, 404, path)

    def test_login_and_signup_redirect_to_the_spa(self):
        login = self.client.get("/accounts/login/")
        self.assertEqual(login.status_code, 302)
        self.assertTrue(login["Location"].startswith(settings.FRONTEND_URL.rstrip("/") + "/login"))
        signup = self.client.get("/accounts/signup/")
        self.assertEqual(signup.status_code, 302)
        self.assertIn("error=not_invited", signup["Location"])

    def test_html_login_post_cannot_skip_2fa(self):
        from accounts.models import User

        User.objects.create_user(email="u@example.com", password="pw-12345678")
        res = self.client.post("/accounts/login/", {"login": "u@example.com", "password": "pw-12345678"})
        self.assertEqual(res.status_code, 302)
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_google_oauth_routes_still_exist(self):
        from django.urls import reverse

        self.assertEqual(reverse("google_login"), "/accounts/google/login/")
        self.assertEqual(reverse("google_callback"), "/accounts/google/login/callback/")

    def test_self_signup_is_closed(self):
        from accounts.adapter import BotlyaAccountAdapter

        self.assertFalse(BotlyaAccountAdapter().is_open_for_signup(None))

    def test_otp_admin_hides_sensitive_data(self):
        self.assertTrue(settings.OTP_ADMIN_HIDE_SENSITIVE_DATA)


class GoogleConnectBlockedAtStartTest(TestCase):
    def test_connect_never_reaches_google(self):
        res = self.client.get("/accounts/google/login/?process=connect")
        self.assertEqual(res.status_code, 302)
        self.assertIn("error=social_error", res["Location"])
        self.assertNotIn("accounts.google.com", res["Location"])

    def test_connect_via_post_never_reaches_google(self):
        res = self.client.post("/accounts/google/login/", {"process": "connect"})
        self.assertEqual(res.status_code, 302)
        self.assertIn("/login?error=social_error", res["Location"])

    def test_hijacked_session_never_reaches_google(self):
        from accounts.models import User

        self.client.force_login(User.objects.create_user(email="u@example.com", password="x"))
        session = self.client.session
        session["hijack_history"] = ["staff-id"]
        session.save()
        res = self.client.get("/accounts/google/login/")
        self.assertIn("error=social_hijacked", res["Location"])
