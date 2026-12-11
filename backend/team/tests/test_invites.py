from django.core import mail
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant, Workspace, WorkspaceMembership

from team.models import Invite, InviteWorkspaceRole


class _Base(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a1 = self.tenant_a.tenants_workspace_set.first()
        self.workspace_a2 = Workspace.objects.create(tenant=self.tenant_a, name="Second")
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()

        self.owner_a = create_user_with_tenant(
            tenant=self.tenant_a, is_owner=True,
            email="owner-a@example.com", password="x",
        )
        self.admin_a1 = create_user_with_tenant(
            tenant=self.tenant_a,
            email="admin-a1@example.com", password="x",
        )
        WorkspaceMembership.objects.create(
            user=self.admin_a1, workspace=self.workspace_a1, role="admin",
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class InviteCreateTest(_Base):
    def test_owner_can_invite(self):
        mail.outbox = []
        self.login(self.owner_a)
        res = self.client.post("/api/team/invites/", {
            "email": "newbie@example.com",
            "memberships": [
                {"workspace_id": str(self.workspace_a1.id), "role": "editor"},
                {"workspace_id": str(self.workspace_a2.id), "role": "viewer"},
            ],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        invite = Invite.objects.get(email="newbie@example.com")
        self.assertEqual(invite.status, "pending")
        self.assertEqual(invite.workspace_roles.count(), 2)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("newbie@example.com", mail.outbox[0].to)

    def test_invite_email_url_is_not_qp_mangled(self):
        """Regression: the invite URL (`accept-invite?token=...`) must
        survive the email's MIME encoding intact. Quoted-printable
        wraps lines at 76 chars and escapes `=` as `=3D`, which would
        leave the recipient with `token=3D...=...` in the rendered URL
        when their mail reader doesn't decode QP (or when copy-pasted
        from raw source). settings.py forces 8bit transfer encoding
        globally; this test verifies it by inspecting the WIRE form
        (`message().as_string()`) rather than `mail.outbox[0].body`."""
        mail.outbox = []
        self.login(self.owner_a)
        res = self.client.post("/api/team/invites/", {
            "email": "wire-test@example.com",
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        invite = Invite.objects.get(email="wire-test@example.com")
        wire = mail.outbox[0].message().as_string()
        # Token appears whole, no QP-encoded `=3D` and no soft-break `=\n`
        # injected into it.
        self.assertIn(invite.token, wire, "token was mangled by transport encoding")
        self.assertNotIn("=3D", wire)
        # Header should advertise 8bit, not quoted-printable.
        self.assertIn("Content-Transfer-Encoding: 8bit", wire)

    def test_workspace_admin_can_invite_only_to_their_workspace(self):
        self.login(self.admin_a1)
        # Inviting to A2 (which they don't admin) → 403.
        res = self.client.post("/api/team/invites/", {
            "email": "rejected@example.com",
            "memberships": [{"workspace_id": str(self.workspace_a2.id), "role": "editor"}],
        }, format="json")
        self.assertEqual(res.status_code, 403)
        # Inviting to A1 (which they admin) → OK.
        res = self.client.post("/api/team/invites/", {
            "email": "ok@example.com",
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)

    def test_workspace_admin_cannot_promote_to_owner(self):
        self.login(self.admin_a1)
        res = self.client.post("/api/team/invites/", {
            "email": "would-be-owner@example.com",
            "is_tenant_owner": True,
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "admin"}],
        }, format="json")
        self.assertEqual(res.status_code, 403)

    def test_email_already_a_user_rejected(self):
        self.login(self.owner_a)
        res = self.client.post("/api/team/invites/", {
            "email": self.admin_a1.email,
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}],
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("email", res.data)
        self.assertEqual(res.data["code"], "member_exists")

    def test_invite_to_email_in_other_tenant_allowed(self):
        """Post 86c9qg28d: the same email can belong to multiple tenants
        via separate `TenantMembership` rows. Inviting an existing user
        of another tenant creates a pending invite; on accept they get a
        new TenantMembership for THIS tenant. Only a user already in the
        SAME tenant is rejected (covered by the prior test)."""
        owner_b = create_user_with_tenant(
            tenant=self.tenant_b, is_owner=True,
            email="owner-b@example.com", password="x",
        )
        self.login(self.owner_a)
        res = self.client.post("/api/team/invites/", {
            "email": owner_b.email,
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(
            Invite.objects.filter(tenant=self.tenant_a, email=owner_b.email).exists()
        )

    def test_pending_invite_dupe_rejected(self):
        self.login(self.owner_a)
        first = self.client.post("/api/team/invites/", {
            "email": "dupe@example.com",
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}],
        }, format="json")
        self.assertEqual(first.status_code, 201)
        second = self.client.post("/api/team/invites/", {
            "email": "dupe@example.com",
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}],
        }, format="json")
        self.assertEqual(second.status_code, 400)

    def test_cross_tenant_workspace_rejected(self):
        self.login(self.owner_a)
        res = self.client.post("/api/team/invites/", {
            "email": "cross@example.com",
            "memberships": [{"workspace_id": str(self.workspace_b.id), "role": "viewer"}],
        }, format="json")
        # Tenant A's owner trying to invite to tenant B's workspace.
        self.assertIn(res.status_code, (400, 403))


class InviteResendRevokeTest(_Base):
    def setUp(self):
        super().setUp()
        self.invite = Invite.objects.create(
            tenant=self.tenant_a, email="pending@example.com",
            invited_by=self.owner_a,
        )
        InviteWorkspaceRole.objects.create(
            invite=self.invite, workspace=self.workspace_a1, role="viewer",
        )

    def test_resend_rotates_token_and_resends_email(self):
        old_token = self.invite.token
        mail.outbox = []
        self.login(self.owner_a)
        res = self.client.post(f"/api/team/invites/{self.invite.id}/resend/")
        self.assertEqual(res.status_code, 200, res.content)
        self.invite.refresh_from_db()
        self.assertNotEqual(self.invite.token, old_token)
        self.assertEqual(len(mail.outbox), 1)

    def test_revoke_marks_status(self):
        self.login(self.owner_a)
        res = self.client.delete(f"/api/team/invites/{self.invite.id}/")
        self.assertEqual(res.status_code, 204)
        self.invite.refresh_from_db()
        self.assertEqual(self.invite.status, "revoked")

    def test_workspace_admin_can_revoke_invite_in_their_workspace(self):
        self.login(self.admin_a1)
        res = self.client.delete(f"/api/team/invites/{self.invite.id}/")
        self.assertEqual(res.status_code, 204)


class InviteCreateSerializerEmailTest(TestCase):
    """Invites use the same email normalization as the Django admin."""

    def test_normalizes_fullwidth_domain(self):
        from team.serializers import InviteCreateSerializer

        s = InviteCreateSerializer(data={"email": " Ada@ｅｘａｍｐｌｅ.com ", "is_tenant_owner": True})
        self.assertTrue(s.is_valid(), s.errors)
        self.assertEqual(s.validated_data["email"], "ada@example.com")

    def test_rejects_non_ascii_homoglyph(self):
        from team.serializers import InviteCreateSerializer

        s = InviteCreateSerializer(data={"email": "ada@exаmple.com", "is_tenant_owner": True})
        self.assertFalse(s.is_valid())
        self.assertIn("email", s.errors)


class OwnerPromotionStaffVsSuperuserTest(TestCase):
    """Ownership is reserved for superusers among platform accounts."""

    def test_only_superuser_staff_can_promote_owners(self):
        from accounts.models import User
        from team.permissions import can_promote_to_tenant_owner

        staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        root = User.objects.create_superuser(email="root@example.com", password="x")
        self.assertFalse(can_promote_to_tenant_owner(staff))
        self.assertTrue(can_promote_to_tenant_owner(root))


class InviteEmailCodeTest(_Base):
    def test_non_ascii_email_has_a_top_level_code(self):
        self.login(self.owner_a)
        res = self.client.post("/api/team/invites/", {
            "email": "ada@exаmple.com",  # Cyrillic "а"
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "editor"}],
        }, format="json")
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(res.data["code"], "email_non_ascii")
        self.assertIn("email", res.data)
        self.assertFalse(Invite.objects.exists())
