from unittest.mock import MagicMock

from allauth.exceptions import ImmediateHttpResponse
from django.test import RequestFactory, TestCase

from accounts.adapter import BotlyaSocialAccountAdapter
from accounts.models import User


def _social(email):
    # Shape of a real allauth SocialLogin for a first-time Google login.
    sl = MagicMock()
    sl.user = MagicMock(email=email)
    sl.state = {"process": "login"}
    sl.is_existing = False
    sl._did_authenticate_by_email = None
    return sl


class IsOpenForSignupTests(TestCase):
    def setUp(self):
        self.adapter = BotlyaSocialAccountAdapter()

    def test_unknown_email_blocked(self):
        self.assertFalse(
            self.adapter.is_open_for_signup(None, _social("ghost@example.com")),
        )

    def test_known_email_allowed(self):
        User.objects.create_user(username="alex", email="alex@example.com", password="x")
        self.assertTrue(
            self.adapter.is_open_for_signup(None, _social("ALEX@example.com")),
        )

    def test_empty_email_blocked(self):
        self.assertFalse(self.adapter.is_open_for_signup(None, _social("")))

    def test_none_email_blocked(self):
        self.assertFalse(self.adapter.is_open_for_signup(None, _social(None)))


class PreSocialLoginTests(TestCase):
    def setUp(self):
        self.adapter = BotlyaSocialAccountAdapter()
        self.factory = RequestFactory()

    def test_unknown_email_redirects_to_login_with_error(self):
        request = self.factory.get("/")
        with self.assertRaises(ImmediateHttpResponse) as ctx:
            self.adapter.pre_social_login(request, _social("ghost@example.com"))
        response = ctx.exception.response
        self.assertEqual(response.status_code, 302)
        self.assertIn("error=not_invited", response.url)
        self.assertIn("/login", response.url)

    def _resolved_by_email(self, user, email):
        # Real allauth shape when a verified Google email matched a user.
        sl = _social(email)
        sl.is_existing = True
        sl.user = user
        sl._did_authenticate_by_email = email
        return sl

    def test_known_email_passes_through(self):
        user = User.objects.create_user(username="alex", email="alex@example.com", password="x")
        request = self.factory.get("/")
        # Should not raise.
        self.adapter.pre_social_login(request, self._resolved_by_email(user, "alex@example.com"))

    def test_known_email_case_insensitive(self):
        user = User.objects.create_user(username="alex", email="alex@example.com", password="x")
        request = self.factory.get("/")
        self.adapter.pre_social_login(request, self._resolved_by_email(user, "ALEX@EXAMPLE.COM"))

    def test_empty_email_redirects_to_login_with_error(self):
        # Without this, allauth would render its HTML "signup closed" page
        # outside the SPA.
        request = self.factory.get("/")
        with self.assertRaises(ImmediateHttpResponse) as ctx:
            self.adapter.pre_social_login(request, _social(""))
        self.assertIn("error=not_invited", ctx.exception.response.url)
