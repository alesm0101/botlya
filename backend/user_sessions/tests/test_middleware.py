from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from user_sessions.middleware import _activity_cache
from user_sessions.models import UserSession


@override_settings(USER_SESSION_ACTIVITY_THROTTLE_SECONDS=60)
class ActivityMiddlewareTest(TestCase):
    def setUp(self):
        _activity_cache.clear()
        self.user = User.objects.create_user(
            email="ada@example.com", password="testpass123",
        )
        self.client = APIClient()
        self.client.post("/api/auth/login/", {
            "email": "ada@example.com", "password": "testpass123",
        }, format="json")

    def test_throttle_skips_within_window(self):
        row = UserSession.objects.get(user=self.user)
        before = row.last_activity_at
        # First request after login already touched. Issue another almost
        # immediately — should NOT update because we're inside the window.
        self.client.get("/api/auth/me/")
        row.refresh_from_db()
        self.assertEqual(row.last_activity_at, before)

    def test_touch_updates_after_window(self):
        row = UserSession.objects.get(user=self.user)
        # Force-expire the in-process cache so the next hit goes through.
        _activity_cache.clear()
        # And rewind last_activity_at so the difference is observable.
        UserSession.objects.filter(pk=row.pk).update(
            last_activity_at=timezone.now() - timedelta(minutes=5),
        )
        self.client.get("/api/auth/me/")
        row.refresh_from_db()
        self.assertGreater(row.last_activity_at, timezone.now() - timedelta(seconds=10))
