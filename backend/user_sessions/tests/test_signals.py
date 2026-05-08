from django.contrib.sessions.models import Session
from django.test import Client, TestCase
from rest_framework.test import APIClient

from accounts.models import User
from user_sessions.models import UserSession


class UserSessionSignalsTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )

    def test_login_creates_user_session_row(self):
        res = self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        rows = UserSession.objects.filter(user=self.user)
        self.assertEqual(rows.count(), 1)
        row = rows.first()
        self.assertTrue(row.session_key)
        self.assertFalse(row.is_hijack)

    def test_logout_deletes_user_session_row(self):
        self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")
        self.assertEqual(UserSession.objects.filter(user=self.user).count(), 1)
        self.client.post("/api/auth/logout/")
        self.assertEqual(UserSession.objects.filter(user=self.user).count(), 0)

    def test_session_key_matches_django_session(self):
        self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")
        row = UserSession.objects.get(user=self.user)
        self.assertTrue(Session.objects.filter(session_key=row.session_key).exists())

    def test_user_agent_and_ip_captured(self):
        # X-Forwarded-For is only honored when TRUST_X_FORWARDED_FOR is True
        # (default is False — see settings.py). Tests that want to assert
        # XFF behavior should override the setting explicitly.
        self.client.post(
            "/api/auth/login/",
            {"email": "ada@example.com", "password": "testpass123"},
            format="json",
            HTTP_USER_AGENT="Mozilla/5.0 (Macintosh) Chrome/120",
            HTTP_X_FORWARDED_FOR="190.10.20.30",
        )
        row = UserSession.objects.get(user=self.user)
        self.assertIn("Chrome", row.user_agent)
        # With TRUST_X_FORWARDED_FOR False (default), we get REMOTE_ADDR
        # instead, which is "127.0.0.1" for the test client.
        self.assertEqual(row.ip_address, "127.0.0.1")


class UserSessionHijackSignalTest(TestCase):
    """Regression test for the hijack flag: real `/hijack/acquire/` flow
    must mark the resulting UserSession as `is_hijack=True` so it's
    filtered out of the target user's /profile listing.

    The naive approach of reading `request.session["hijack_history"]` at
    `user_logged_in` time DOESN'T work — django-hijack pushes onto the
    history AFTER the login signal fires. We rely on the `hijack_started`
    signal instead."""

    def setUp(self):
        self.staff = User.objects.create_user(
            email="staff@example.com", password="x",
            is_staff=True, is_superuser=True,
        )
        self.target = User.objects.create_user(
            email="target@example.com", password="x",
        )

    def test_hijack_acquire_marks_session_as_hijack(self):
        # Use Django's regular Client (not APIClient) for the /hijack/
        # endpoints, mirroring core/tests/test_hijack.py.
        client = Client()
        client.force_login(self.staff)
        # Real /hijack/acquire/ flow.
        res = client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        # 302 redirect on success.
        self.assertIn(res.status_code, (200, 302))
        # The active session belongs to the target now AND is marked hijack.
        rows = UserSession.objects.filter(user=self.target, is_hijack=True)
        self.assertEqual(rows.count(), 1, list(UserSession.objects.values()))
