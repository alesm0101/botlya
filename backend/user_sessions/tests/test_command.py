from io import StringIO

from django.contrib.sessions.models import Session
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from accounts.models import User
from user_sessions.models import UserSession


class PruneExpiredSessionsTest(TestCase):
    def test_orphans_are_deleted_live_rows_kept(self):
        u = User.objects.create_user(email="ada@example.com", password="x")
        live = Session.objects.create(
            session_key="l" * 32, session_data="",
            expire_date=timezone.now() + timezone.timedelta(days=1),
        )
        UserSession.objects.create(
            user=u, session_key=live.session_key, ip_address="1.1.1.1",
        )
        UserSession.objects.create(
            user=u, session_key="orphan-" + "o" * 27, ip_address="2.2.2.2",
        )
        out = StringIO()
        call_command("prune_expired_sessions", stdout=out)
        self.assertIn("deleted 1", out.getvalue())
        remaining = UserSession.objects.filter(user=u)
        self.assertEqual(remaining.count(), 1)
        self.assertEqual(remaining.first().session_key, live.session_key)
