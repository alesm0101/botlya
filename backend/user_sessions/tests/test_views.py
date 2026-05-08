from django.contrib.sessions.models import Session
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from user_sessions.models import UserSession


class SessionsAPITest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        self.client = APIClient()
        self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")

    def _current_session_key(self):
        return self.client.session.session_key

    def _make_other_session(self, user_agent="Other Browser", is_hijack=False):
        """Create a fake `django_session` + `UserSession` pair to simulate
        another active session for the same user. Returns the UserSession id."""
        # Real django_session row so the API filter (live_keys) keeps it.
        s = Session.objects.create(
            session_key="z" * 32,
            session_data="",
            expire_date=timezone.now() + timezone.timedelta(days=1),
        )
        row = UserSession.objects.create(
            user=self.user,
            session_key=s.session_key,
            user_agent=user_agent,
            ip_address="10.0.0.1",
            is_hijack=is_hijack,
        )
        return row

    def test_list_returns_only_my_sessions(self):
        # Another user logs in.
        other = User.objects.create_user(email="bob@example.com", password="x")
        APIClient().post("/api/auth/login/", {
            "email": "bob@example.com", "password": "x",
        }, format="json")
        # My listing should not include Bob's session.
        res = self.client.get("/api/auth/me/sessions/")
        self.assertEqual(res.status_code, 200)
        users = {row["ip_address"] for row in res.data["results"]}
        # Only the one created by my login.
        self.assertEqual(len(res.data["results"]), 1)
        self.assertNotIn(other.email, str(res.data))

    def test_list_marks_current_session(self):
        self._make_other_session()
        res = self.client.get("/api/auth/me/sessions/")
        self.assertEqual(len(res.data["results"]), 2)
        currents = [r for r in res.data["results"] if r["is_current"]]
        self.assertEqual(len(currents), 1)

    def test_list_filters_hijack_rows(self):
        self._make_other_session(is_hijack=True)
        res = self.client.get("/api/auth/me/sessions/")
        # Only my own (non-hijack) login shows up.
        self.assertEqual(len(res.data["results"]), 1)

    def test_list_filters_orphan_rows(self):
        # Create a UserSession whose django_session row was wiped.
        UserSession.objects.create(
            user=self.user, session_key="orphan-" + "x" * 27, ip_address="10.1.1.1",
        )
        res = self.client.get("/api/auth/me/sessions/")
        self.assertEqual(len(res.data["results"]), 1)

    def test_revoke_session_deletes_row_and_django_session(self):
        other = self._make_other_session()
        res = self.client.delete(f"/api/auth/me/sessions/{other.id}/")
        self.assertEqual(res.status_code, 204, res.content)
        self.assertFalse(UserSession.objects.filter(pk=other.id).exists())
        self.assertFalse(Session.objects.filter(session_key="z" * 32).exists())

    def test_revoke_current_session_returns_400(self):
        my_row = UserSession.objects.get(user=self.user)
        res = self.client.delete(f"/api/auth/me/sessions/{my_row.id}/")
        self.assertEqual(res.status_code, 400)
        self.assertTrue(UserSession.objects.filter(pk=my_row.id).exists())

    def test_revoke_other_users_session_returns_404(self):
        other_user = User.objects.create_user(email="bob@example.com", password="x")
        s = Session.objects.create(
            session_key="b" * 32, session_data="",
            expire_date=timezone.now() + timezone.timedelta(days=1),
        )
        their_row = UserSession.objects.create(
            user=other_user, session_key=s.session_key, ip_address="9.9.9.9",
        )
        res = self.client.delete(f"/api/auth/me/sessions/{their_row.id}/")
        self.assertEqual(res.status_code, 404)
        self.assertTrue(UserSession.objects.filter(pk=their_row.id).exists())

    def test_revoke_others_keeps_current(self):
        a = self._make_other_session(user_agent="Other A")
        # Build a second one with a distinct session_key.
        b_session = Session.objects.create(
            session_key="y" * 32, session_data="",
            expire_date=timezone.now() + timezone.timedelta(days=1),
        )
        UserSession.objects.create(
            user=self.user, session_key=b_session.session_key, ip_address="10.0.0.2",
        )
        res = self.client.post("/api/auth/me/sessions/revoke-others/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["revoked"], 2)
        # Only the current session remains.
        remaining = UserSession.objects.filter(user=self.user)
        self.assertEqual(remaining.count(), 1)
        self.assertEqual(remaining.first().session_key, self._current_session_key())
        # Underlying Session rows for the revoked ones are gone.
        self.assertFalse(Session.objects.filter(session_key="z" * 32).exists())
        self.assertFalse(Session.objects.filter(session_key="y" * 32).exists())
        # Note: row `a` is still in scope but already deleted via revoke-others.
        self.assertIsNotNone(a)

    def test_anonymous_cannot_list(self):
        c = APIClient()
        res = c.get("/api/auth/me/sessions/")
        self.assertEqual(res.status_code, 403)
