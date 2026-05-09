from datetime import timedelta

from allauth.account.models import EmailAddress
from django.test import TestCase
from django.utils import timezone
from django_otp.plugins.otp_totp.models import TOTPDevice
from rest_framework.test import APIClient

from accounts.models import User
from tenants.models import Tenant, Workspace, WorkspaceMembership

from team.models import Invite, InviteWorkspaceRole


class _Base(TestCase):
    def setUp(self):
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


class AcceptExistingUserTest(_Base):
    def test_existing_user_no_tenant_links_in(self):
        existing = User.objects.create_user(
            email="loner@example.com", password="x",
        )
        # Loner is not in any tenant.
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

    def test_existing_user_in_other_tenant_rejected(self):
        other_tenant = Tenant.objects.create(name="Other")
        existing = User.objects.create_user(
            email="busy@example.com", password="x", tenant=other_tenant,
        )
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
        invite = self.make_invite(email="alreadyenrolled@example.com")
        res = self.client.post("/api/team/accept-invite/", {
            "token": invite.token,
        }, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertIn("user", res.data)
