from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from tenants.models import Tenant, Workspace


class WorkspaceAPITestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a1 = self.tenant_a.tenants_workspace_set.first()
        self.workspace_a2 = Workspace.objects.create(
            tenant=self.tenant_a, name="Second"
        )
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()

        self.user_a = User.objects.create_user(
            username="user_a",
            password="test",
            tenant=self.tenant_a,
            workspace=self.workspace_a1,
            role="admin",
        )
        self.user_b = User.objects.create_user(
            username="user_b",
            password="test",
            tenant=self.tenant_b,
            workspace=self.workspace_b,
            role="admin",
        )
        self.user_no_tenant = User.objects.create_user(
            username="loner", password="test", role="viewer"
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class WorkspaceListTests(WorkspaceAPITestBase):
    def test_anonymous_cannot_list(self):
        res = self.client.get("/api/workspaces/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_user_lists_only_own_tenant_workspaces(self):
        self.login(self.user_a)
        res = self.client.get("/api/workspaces/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = {w["id"] for w in res.json()}
        self.assertEqual(ids, {str(self.workspace_a1.id), str(self.workspace_a2.id)})

    def test_other_tenant_workspaces_excluded(self):
        self.login(self.user_a)
        res = self.client.get("/api/workspaces/")
        ids = {w["id"] for w in res.json()}
        self.assertNotIn(str(self.workspace_b.id), ids)

    def test_user_without_tenant_gets_empty(self):
        self.login(self.user_no_tenant)
        res = self.client.get("/api/workspaces/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.json(), [])

    def test_inactive_workspaces_excluded(self):
        self.workspace_a2.active = False
        self.workspace_a2.save()
        self.login(self.user_a)
        res = self.client.get("/api/workspaces/")
        ids = {w["id"] for w in res.json()}
        self.assertEqual(ids, {str(self.workspace_a1.id)})


class WorkspaceActivateTests(WorkspaceAPITestBase):
    def test_user_can_activate_own_workspace(self):
        self.login(self.user_a)
        res = self.client.post(f"/api/workspaces/{self.workspace_a2.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user_a.refresh_from_db()
        self.assertEqual(self.user_a.workspace_id, self.workspace_a2.id)

    def test_user_cannot_activate_other_tenant_workspace(self):
        self.login(self.user_a)
        res = self.client.post(f"/api/workspaces/{self.workspace_b.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        self.user_a.refresh_from_db()
        # workspace did not change
        self.assertEqual(self.user_a.workspace_id, self.workspace_a1.id)

    def test_anonymous_cannot_activate(self):
        res = self.client.post(f"/api/workspaces/{self.workspace_a1.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class MeIncludesWorkspaceTests(WorkspaceAPITestBase):
    def test_me_returns_workspace_info(self):
        self.login(self.user_a)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertEqual(body["workspace_id"], str(self.workspace_a1.id))
        self.assertEqual(body["workspace_name"], self.workspace_a1.name)
        self.assertEqual(body["workspace_slug"], self.workspace_a1.slug)

    def test_me_auto_assigns_first_workspace_when_user_has_none(self):
        self.user_a.workspace = None
        self.user_a.save(update_fields=["workspace"])
        self.login(self.user_a)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertIsNotNone(body["workspace_id"])
        self.user_a.refresh_from_db()
        self.assertEqual(str(self.user_a.workspace_id), body["workspace_id"])

    def test_me_workspace_null_for_user_without_tenant(self):
        self.login(self.user_no_tenant)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertIsNone(body["workspace_id"])
        self.assertIsNone(body["workspace_name"])
