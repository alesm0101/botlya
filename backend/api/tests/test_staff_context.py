"""Platform staff without a TenantMembership (ticket 123nx3khxkr).

The SPA and the backend agree on one server-activated workspace; the
caller's `request.tenant` stays membership-based (decision recorded in
docs/ARCHITECTURE.md), and the places that need "the tenant being viewed"
take it from the active workspace.
"""
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from core.tests.factories import create_user_with_membership
from pages.models import Page
from tenants.models import Tenant


class StaffTenantContextTest(TestCase):
    def setUp(self):
        self.tenant_a = Tenant.objects.create(name="Botlya")
        self.tenant_b = Tenant.objects.create(name="Motlix")
        self.ws_a = self.tenant_a.tenants_workspace_set.first()
        self.ws_b = self.tenant_b.tenants_workspace_set.first()
        self.owner_a = create_user_with_membership(
            workspace=self.ws_a, role="admin", is_tenant_owner=True,
            username="owner-a", email="owner-a@example.com", password="x", tenant=self.tenant_a,
        )
        Page.objects.create(workspace=self.ws_a)
        Page.objects.create(workspace=self.ws_b)
        self.staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        self.client = APIClient()
        self.client.force_login(self.staff)

    def _activate(self, workspace):
        res = self.client.post(f"/api/workspaces/{workspace.id}/activate/")
        self.assertEqual(res.status_code, 200, res.content)

    def test_me_gives_staff_no_arbitrary_default(self):
        res = self.client.get("/api/auth/me/")
        self.assertIsNone(res.data["active_workspace_id"])
        self.staff.refresh_from_db()
        self.assertIsNone(self.staff.active_workspace_id)

    def test_staff_sees_every_workspace(self):
        res = self.client.get("/api/workspaces/")
        ids = {str(w["id"]) for w in (res.data["results"] if isinstance(res.data, dict) else res.data)}
        self.assertTrue({str(self.ws_a.id), str(self.ws_b.id)} <= ids)

    def test_lists_and_creates_follow_the_active_workspace(self):
        self._activate(self.ws_a)
        res = self.client.get("/api/pages/")
        rows = res.data["results"] if isinstance(res.data, dict) else res.data
        self.assertEqual({str(row["workspace"]) for row in rows}, {str(self.ws_a.id)})
        res = self.client.post("/api/pages/", {"status": "draft"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Page.objects.get(pk=res.data["id"]).workspace_id, self.ws_a.id)

    def test_switching_tenant_keeps_working(self):
        self._activate(self.ws_a)
        self._activate(self.ws_b)
        self.staff.refresh_from_db()
        self.assertEqual(self.staff.active_workspace_id, self.ws_b.id)

    def test_team_roster_is_the_viewed_tenant(self):
        # (No active workspace → no tenant: covered by StaffWithoutActiveTenantTest.)
        self._activate(self.ws_a)
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 200, res.content)
        emails = {member["email"] for member in res.data}
        self.assertIn("owner-a@example.com", emails)

    def test_invite_goes_to_the_viewed_tenant(self):
        from team.models import Invite

        self._activate(self.ws_a)
        res = self.client.post("/api/team/invites/", {
            "email": "new@example.com",
            "memberships": [{"workspace_id": str(self.ws_a.id), "role": "editor"}],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Invite.objects.get(email="new@example.com").tenant_id, self.tenant_a.id)

    def test_request_tenant_stays_membership_based(self):
        """Tenant policies (e.g. require_2fa) don't start applying to staff."""
        from api.views_2fa import _user_must_setup_2fa

        self.tenant_a.require_2fa = True
        self.tenant_a.save(update_fields=["require_2fa"])
        self.staff.active_workspace = self.ws_a
        self.staff.save(update_fields=["active_workspace"])
        self.assertEqual(self.staff.resolved_tenant_context(), (None, None))
        with self.settings(STAFF_REQUIRE_2FA=False):
            self.assertFalse(_user_must_setup_2fa(self.staff))


class StaffWithOneMembershipTest(TestCase):
    """Staff who belong to tenant A but look at tenant B act on B, not on the
    membership-based `request.tenant` (A)."""

    def setUp(self):
        self.tenant_a = Tenant.objects.create(name="Botlya")
        self.tenant_b = Tenant.objects.create(name="Motlix")
        self.ws_a = self.tenant_a.tenants_workspace_set.first()
        self.ws_b = self.tenant_b.tenants_workspace_set.first()
        self.staff = create_user_with_membership(
            workspace=self.ws_a, role="admin", username="staff", email="staff@example.com",
            password="x", tenant=self.tenant_a,
        )
        self.staff.is_staff = True
        self.staff.save(update_fields=["is_staff"])
        self.member_a = create_user_with_membership(
            workspace=self.ws_a, role="editor", username="ma", email="member-a@example.com",
            password="x", tenant=self.tenant_a,
        )
        self.member_b = create_user_with_membership(
            workspace=self.ws_b, role="editor", username="mb", email="member-b@example.com",
            password="x", tenant=self.tenant_b,
        )
        self.client = APIClient()
        self.client.force_login(self.staff)
        res = self.client.post(f"/api/workspaces/{self.ws_b.id}/activate/")
        self.assertEqual(res.status_code, 200, res.content)

    def test_team_roster_is_the_viewed_tenant_only(self):
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 200, res.content)
        emails = {member["email"] for member in res.data}
        self.assertIn("member-b@example.com", emails)
        self.assertNotIn("member-a@example.com", emails)

    def test_remove_member_hits_the_viewed_tenant(self):
        from tenants.models import TenantMembership

        res = self.client.delete(f"/api/team/members/{self.member_b.pk}/delete/")
        self.assertIn(res.status_code, (204, 200), res.content)
        self.assertFalse(TenantMembership.objects.filter(user=self.member_b, tenant=self.tenant_b).exists())
        # Removal is scoped to the viewed tenant (B): a member of A is left
        # untouched (no-op for B), never removed from A.
        self.client.delete(f"/api/team/members/{self.member_a.pk}/delete/")
        self.assertTrue(TenantMembership.objects.filter(user=self.member_a, tenant=self.tenant_a).exists())

    def test_create_workspace_goes_to_the_sent_tenant(self):
        from tenants.models import Workspace, WorkspaceMembership

        res = self.client.post("/api/workspaces/", {"name": "Shop", "tenant": str(self.tenant_b.id)}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        workspace = Workspace.objects.get(pk=res.data["id"])
        self.assertEqual(workspace.tenant_id, self.tenant_b.id)
        # Not a member of B: no membership is added there.
        self.assertFalse(WorkspaceMembership.objects.filter(user=self.staff, workspace=workspace).exists())

    def test_create_workspace_in_own_tenant_adds_membership(self):
        from tenants.models import Workspace, WorkspaceMembership

        res = self.client.post("/api/workspaces/", {"name": "Blog", "tenant": str(self.tenant_a.id)}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        workspace = Workspace.objects.get(pk=res.data["id"])
        self.assertTrue(WorkspaceMembership.objects.filter(user=self.staff, workspace=workspace).exists())


class WorkspaceReachTest(TestCase):
    def setUp(self):
        self.tenant_a = Tenant.objects.create(name="Botlya")
        self.tenant_b = Tenant.objects.create(name="Motlix")
        self.ws_a = self.tenant_a.tenants_workspace_set.first()
        self.ws_b = self.tenant_b.tenants_workspace_set.first()
        self.client = APIClient()

    def test_regular_user_cannot_list_or_activate_another_tenants_workspace(self):
        user = create_user_with_membership(
            workspace=self.ws_a, role="editor", username="u", email="u@example.com", password="x", tenant=self.tenant_a,
        )
        self.client.force_login(user)
        res = self.client.get("/api/workspaces/")
        rows = res.data["results"] if isinstance(res.data, dict) else res.data
        self.assertNotIn(str(self.ws_b.id), {str(w["id"]) for w in rows})
        res = self.client.post(f"/api/workspaces/{self.ws_b.id}/activate/")
        self.assertEqual(res.status_code, 404)

    def test_staff_list_hides_inactive_and_activate_refuses_them(self):
        from tenants.models import Workspace

        staff = User.objects.create_user(email="staff@example.com", password="x", is_staff=True)
        self.client.force_login(staff)
        off = Workspace.objects.create(tenant=self.tenant_b, name="Old", active=False)
        res = self.client.get("/api/workspaces/")
        rows = res.data["results"] if isinstance(res.data, dict) else res.data
        self.assertNotIn(str(off.id), {str(w["id"]) for w in rows})
        res = self.client.post(f"/api/workspaces/{off.id}/activate/")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["code"], "workspace_inactive")

    def test_superuser_without_is_staff_is_not_a_platform_account_here(self):
        """Decision: workspace/tenant platform reach follows `is_staff`
        (createsuperuser always sets it)."""
        root = User.objects.create_user(email="root@example.com", password="x", is_superuser=True, is_staff=False)
        self.client.force_login(root)
        res = self.client.post(f"/api/workspaces/{self.ws_b.id}/activate/")
        self.assertEqual(res.status_code, 404)
