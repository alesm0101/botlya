from django.contrib.sessions.models import Session
from django.test import TestCase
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
        self.client.post(
            "/api/auth/login/",
            {"email": "ada@example.com", "password": "testpass123"},
            format="json",
            HTTP_USER_AGENT="Mozilla/5.0 (Macintosh) Chrome/120",
            HTTP_X_FORWARDED_FOR="190.10.20.30",
        )
        row = UserSession.objects.get(user=self.user)
        self.assertIn("Chrome", row.user_agent)
        self.assertEqual(row.ip_address, "190.10.20.30")
