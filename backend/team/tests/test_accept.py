from datetime import timedelta

from allauth.account.models import EmailAddress
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework.test import APIClient

from accounts.models import User
from tenants.models import Tenant, Workspace, WorkspaceMembership

from team.models import Invite, InviteWorkspaceRole


class _Base(TestCase):
    def setUp(self):
        # DRF's SimpleRateThrottle stores hits in the default cache; in
        # tests that cache persists across cases within the same process,
        # so a burst test poisons subsequent ones. Clear it.
        cache.clear()
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace_2 = Workspace.objects.create(tenant=self.tenant, name="Second")
        self.owner = User.objects.create_user(
            email="owner@example.com", password="x",
            tenant=self.tenant, is_tenant_owner=True,
        )

    def make_invite(self, email="newbie@example.com", **kwargs):
        invite = Invite.objects.create(
            tenant=self.tenant, email=email, invited_by=self.owner, **kwargs,
        )
        InviteWorkspaceRole.objects.create(
            invite=invite, workspace=self.workspace, role="editor",
        )
        return invite


class AcceptHappyPathTest(_Base):
    def test_new_user_accepts_creates_user_and_memberships(self):
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
            "first_name": "Newbie",
            "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["user"]["email"], "newbie@example.com")
        # User was created with the right tenant.
        user = User.objects.get(email="newbie@example.com")
        self.assertEqual(user.tenant_id, self.tenant.id)
        self.assertFalse(user.is_tenant_owner)
        # Membership created.
        self.assertTrue(
            WorkspaceMembership.objects.filter(
                user=user, workspace=self.workspace, role="editor",
            ).exists()
        )
        # Email is verified.
        ea = EmailAddress.objects.get(user=user, email="newbie@example.com")
        self.assertTrue(ea.verified)
        self.assertTrue(ea.primary)
        # Invite marked accepted.
        invite.refresh_from_db()
        self.assertEqual(invite.status, "accepted")
        self.assertIsNotNone(invite.accepted_at)

    def test_invite_with_owner_flag_promotes(self):
        invite = self.make_invite(email="boss@example.com", is_tenant_owner=True)
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        user = User.objects.get(email="boss@example.com")
        self.assertTrue(user.is_tenant_owner)


class AcceptPasswordValidationTest(_Base):
    def test_weak_password_rejected(self):
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "abc",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("password", res.data)
        # User was not created — the entire transaction rolled back.
        self.assertFalse(User.objects.filter(email="newbie@example.com").exists())
        # Invite is still pending — not consumed by a failed attempt.
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")

    def test_numeric_only_password_rejected(self):
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "12345678",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("password", res.data)


class AcceptExistingUserTest(_Base):
    """An invite for an existing email requires the recipient to be
    authenticated as that user. This prevents a leaked invite link from
    auto-logging-in someone else under that account."""

    def test_anonymous_existing_user_returns_401_with_requires_login(self):
        existing = User.objects.create_user(  # noqa: F841
            email="loner@example.com", password="x",
        )
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 401, res.content)
        self.assertTrue(res.data.get("requires_login"))
        self.assertEqual(res.data.get("email"), "loner@example.com")
        # Invite is NOT consumed.
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")

    def test_logged_in_as_invited_user_links_in(self):
        existing = User.objects.create_user(
            email="loner@example.com", password="x",
        )
        # Loner is not in any tenant. Sign them in.
        self.client.force_login(existing)
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        existing.refresh_from_db()
        self.assertEqual(existing.tenant_id, self.tenant.id)
        self.assertTrue(
            WorkspaceMembership.objects.filter(
                user=existing, workspace=self.workspace, role="editor",
            ).exists()
        )

    def test_logged_in_as_different_user_returns_403_wrong_user(self):
        existing = User.objects.create_user(
            email="loner@example.com", password="x",
        )
        other = User.objects.create_user(
            email="other@example.com", password="x", tenant=self.tenant,
        )
        self.client.force_login(other)
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 403, res.content)
        self.assertTrue(res.data.get("wrong_user"))
        # Loner is unchanged; no spurious membership.
        existing.refresh_from_db()
        self.assertIsNone(existing.tenant_id)
        self.assertFalse(WorkspaceMembership.objects.filter(user=existing).exists())

    def test_inactive_existing_user_cannot_accept(self):
        """An inactive existing user can't authenticate. Django's auth
        backend (`ModelBackend.get_user`) returns AnonymousUser for any
        inactive id in the session, so request.user is anonymous and
        the endpoint returns 401 requires_login. The invite is NOT
        consumed and no membership is created. Pinned to 401 — if
        production behavior ever flips to 403, this regresses loud."""
        existing = User.objects.create_user(
            email="loner@example.com", password="x",
        )
        existing.is_active = False
        existing.save(update_fields=["is_active"])
        self.client.force_login(existing)
        invite = self.make_invite(email="loner@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 401, res.content)
        self.assertTrue(res.data.get("requires_login"))
        self.assertFalse(WorkspaceMembership.objects.filter(user=existing).exists())
        invite.refresh_from_db()
        self.assertEqual(invite.status, "pending")

    def test_existing_user_in_other_tenant_rejected(self):
        other_tenant = Tenant.objects.create(name="Other")
        existing = User.objects.create_user(
            email="busy@example.com", password="x", tenant=other_tenant,
        )
        self.client.force_login(existing)
        invite = self.make_invite(email="busy@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 409, res.content)


class AcceptErrorPathsTest(_Base):
    def test_invalid_token(self):
        res = self.client.post("/api/team/accept-invite/", {
            "token": "garbage", "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_expired_token(self):
        invite = self.make_invite()
        invite.expires_at = timezone.now() - timedelta(days=1)
        invite.save(update_fields=["expires_at"])
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 410)
        invite.refresh_from_db()
        self.assertEqual(invite.status, "expired")

    def test_revoked_invite(self):
        invite = self.make_invite()
        invite.status = "revoked"
        invite.save(update_fields=["status"])
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_token_reuse_after_accept(self):
        invite = self.make_invite()
        first = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(first.status_code, 200)
        second = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(second.status_code, 400)

    def test_resent_invite_old_token_rejected(self):
        """After a resend (token rotation), the old token must not work."""
        invite = self.make_invite()
        old_token = invite.token
        # Simulate the resend rotation that the resend endpoint performs.
        from team.models import default_invite_expires_at, generate_invite_token
        invite.token = generate_invite_token()
        invite.expires_at = default_invite_expires_at()
        invite.save(update_fields=["token", "expires_at"])

        res = self.client.post("/api/team/accept-invite/", {
            "token": old_token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 400)


class AcceptTenant2FATest(_Base):
    def test_tenant_require_2fa_returns_setup_challenge(self):
        self.tenant.require_2fa = True
        self.tenant.save(update_fields=["require_2fa"])
        invite = self.make_invite()
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token, "password": "verystrongpass-1",
        }, format="json")
        self.assertEqual(res.status_code, 202, res.content)
        self.assertTrue(res.data["requires_2fa_setup"])
        self.assertTrue(res.data["setup_token"])

    def test_tenant_require_2fa_with_existing_2fa_completes(self):
        self.tenant.require_2fa = True
        self.tenant.save(update_fields=["require_2fa"])
        existing = User.objects.create_user(
            email="alreadyenrolled@example.com", password="x",
        )
        TOTPDevice.objects.create(user=existing, name="default", confirmed=True)
        self.client.force_login(existing)
        invite = self.make_invite(email="alreadyenrolled@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("user", res.data)


class AcceptInviteThrottleWiredTest(_Base):
    """The throttle is exercised in production; here we just verify
    the view actually advertises the AcceptInviteThrottle class. We
    don't try to drive it from a test, because DRF caches its settings
    at import time and `override_settings` does not retro-apply to the
    throttle scope rates."""
    def test_throttle_class_attached_to_view(self):
        from team.views import AcceptInviteThrottle, accept_invite
        # `accept_invite` is wrapped by drf decorators; the throttle
        # classes live on the view's underlying class via @throttle_classes.
        cls = accept_invite.cls
        self.assertIn(AcceptInviteThrottle, cls.throttle_classes)
        # And our subclass advertises the right scope.
        self.assertEqual(AcceptInviteThrottle.scope, "accept_invite")
