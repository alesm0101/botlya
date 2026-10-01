"""Tests for the django-hijack integration: signal -> AuditLog wiring +
`_user_payload` exposing impersonation state to the SPA.
"""
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from accounts.models import User
from core.models import AuditLog
from core.tests.factories import create_user_with_membership
from tenants.models import Tenant


class HijackSignalTests(TestCase):
    """`hijack_started` / `hijack_ended` should each append an AuditLog row
    attributed to the hijacker (NOT the impersonated user)."""

    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.staff = User.objects.create_user(
            username="staff", password="x", is_staff=True, is_superuser=True,
        )
        self.target = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="target", password="x", tenant=self.tenant,
        )

    def test_hijack_acquire_writes_audit_row(self):
        self.client.force_login(self.staff)
        res = self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        self.assertEqual(res.status_code, 302, msg=res.content)

        row = AuditLog.objects.get(action="hijack_started")
        self.assertEqual(row.user, self.staff)
        self.assertEqual(row.model_name, "User")
        self.assertEqual(row.object_id, str(self.target.pk))
        self.assertEqual(row.metadata["hijacked_user_id"], str(self.target.pk))
        self.assertEqual(row.metadata["hijacked_email"], self.target.email)

    def test_hijack_release_writes_audit_row(self):
        self.client.force_login(self.staff)
        self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        # `hijack_started` row is the only one so far.
        self.assertEqual(AuditLog.objects.filter(action="hijack_ended").count(), 0)

        res = self.client.post("/hijack/release/")
        self.assertEqual(res.status_code, 302, msg=res.content)

        row = AuditLog.objects.get(action="hijack_ended")
        self.assertEqual(row.user, self.staff)
        self.assertEqual(row.object_id, str(self.target.pk))


class HijackPayloadTests(TestCase):
    """When the active session is hijacked, `/api/auth/me/` should expose
    `is_hijacked=True` plus the hijacker identity so the SPA can render the
    HijackBanner with a Stop impersonating action."""

    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.staff = User.objects.create_user(
            username="staff", email="staff@example.test",
            password="x", is_staff=True, is_superuser=True,
        )
        self.target = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="target", email="target@example.test",
            password="x", tenant=self.tenant,
        )

    def test_payload_outside_hijack_has_flags_off(self):
        self.client.force_login(self.staff)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertFalse(data["is_hijacked"])
        self.assertIsNone(data["hijacker_id"])
        self.assertIsNone(data["hijacker_email"])

    def test_payload_during_hijack_exposes_hijacker(self):
        self.client.force_login(self.staff)
        self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})

        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        # `email` reflects the impersonated target; `is_staff` follows the
        # target too (django-hijack swaps request.user wholesale).
        self.assertEqual(data["email"], "target@example.test")
        self.assertTrue(data["is_hijacked"])
        self.assertEqual(data["hijacker_id"], str(self.staff.pk))
        self.assertEqual(data["hijacker_email"], "staff@example.test")


@override_settings(STAFF_REQUIRE_2FA=True)
class HijackRequiresVerifiedSessionTest(TestCase):
    """With STAFF_REQUIRE_2FA, acquire needs a session that passed OTP, not
    just a hijacker who owns a confirmed device."""

    def setUp(self):
        from django_otp.plugins.otp_totp.models import TOTPDevice

        self.staff = User.objects.create_user(
            email="staff@example.com", password="x", is_staff=True, is_superuser=True,
        )
        self.device = TOTPDevice.objects.create(user=self.staff, name="phone", confirmed=True)
        self.target = User.objects.create_user(email="target@example.com", password="x")
        self.client.force_login(self.staff)

    def test_unverified_session_is_forbidden(self):
        res = self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        self.assertEqual(res.status_code, 403)
        self.assertFalse(AuditLog.objects.filter(action="hijack_started").exists())

    def test_verified_session_may_hijack(self):
        session = self.client.session
        session["otp_device_id"] = self.device.persistent_id
        session.save()
        res = self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        self.assertEqual(res.status_code, 302, msg=res.content)
        self.assertTrue(AuditLog.objects.filter(action="hijack_started").exists())


@override_settings(STAFF_REQUIRE_2FA=True)
class HijackKeepsHijackerSecondFactorTest(TestCase):
    """Acquire/release log in through `login()`, which flushes the session:
    the hijacker's OTP verification and auth_time are carried back, and
    neither hijack login counts as a fresh authentication."""

    def setUp(self):
        import time

        from django_otp.plugins.otp_totp.models import TOTPDevice

        self.staff = User.objects.create_user(
            email="staff@example.com", password="x", is_staff=True, is_superuser=True,
        )
        self.device = TOTPDevice.objects.create(user=self.staff, name="phone", confirmed=True)
        self.target = User.objects.create_user(email="target@example.com", password="x")
        self.client.force_login(self.staff)
        self.old_auth_time = int(time.time()) - 3600
        session = self.client.session
        session["otp_device_id"] = self.device.persistent_id
        session["auth_time"] = self.old_auth_time
        session.save()

    def test_acquire_then_release_restores_verified_session(self):
        import time

        before = int(time.time())
        res = self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        self.assertEqual(res.status_code, 302, msg=res.content)
        session = self.client.session
        self.assertEqual(str(session.get("_auth_user_id")), str(self.target.pk))
        auth_time = session.get("auth_time")
        self.assertFalse(isinstance(auth_time, int) and auth_time >= before, auth_time)

        res = self.client.post("/hijack/release/")
        self.assertEqual(res.status_code, 302, msg=res.content)
        session = self.client.session
        self.assertEqual(str(session.get("_auth_user_id")), str(self.staff.pk))
        self.assertEqual(session.get("otp_device_id"), self.device.persistent_id)
        self.assertEqual(session.get("auth_time"), self.old_auth_time)
        self.assertNotIn("hijacker_otp_device", session)
        self.assertNotIn("hijacker_auth_time", session)
        # Still verified: a second hijack is allowed.
        res = self.client.post("/hijack/acquire/", {"user_pk": self.target.pk})
        self.assertEqual(res.status_code, 302, msg=res.content)
