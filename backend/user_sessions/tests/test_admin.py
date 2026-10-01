from django.contrib.auth.models import Permission
from django.test import TestCase
from django.urls import reverse

from accounts.models import User
from user_sessions.models import UserSession


class UserSessionAdminTest(TestCase):
    """The admin never renders a usable session key, and plain staff can't
    see other platform accounts' sessions."""

    def setUp(self):
        self.root = User.objects.create_superuser(email="root@example.com", password="x")
        self.staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        self.staff.user_permissions.set(
            Permission.objects.filter(content_type__app_label="user_sessions", codename__startswith="view_"),
        )
        self.regular = User.objects.create_user(email="ada@example.com", password="x")
        self.other_staff = User.objects.create_user(email="ops@example.com", password="x", is_staff=True)
        self.regular_session = UserSession.objects.create(user=self.regular, session_key="regkey" + "r" * 26)
        self.staff_session = UserSession.objects.create(user=self.other_staff, session_key="stfkey" + "s" * 26)
        self.root_session = UserSession.objects.create(user=self.root, session_key="rtkey9" + "t" * 26)

    def _changelist(self):
        return self.client.get(reverse("admin:user_sessions_usersession_changelist"))

    def _change(self, row):
        return self.client.get(reverse("admin:user_sessions_usersession_change", args=[row.pk]))

    def test_full_session_key_is_never_rendered(self):
        self.client.force_login(self.root)
        body = self._changelist().content.decode()
        page = self._change(self.regular_session)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "regkey")
        for row in (self.regular_session, self.staff_session, self.root_session):
            self.assertNotIn(row.session_key, body)
        self.assertNotIn(self.regular_session.session_key, page.content.decode())

    def test_plain_staff_only_see_regular_users_sessions(self):
        self.client.force_login(self.staff)
        res = self._changelist()
        self.assertEqual(res.status_code, 200)
        self.assertContains(res, "ada@example.com")
        self.assertNotContains(res, "ops@example.com")
        self.assertNotContains(res, "root@example.com")
        self.assertEqual(self._change(self.regular_session).status_code, 200)
        for row in (self.staff_session, self.root_session):
            res = self._change(row)
            self.assertIn(res.status_code, (302, 403))
            self.assertNotContains(res, row.user.email, status_code=res.status_code)
