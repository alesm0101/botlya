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
