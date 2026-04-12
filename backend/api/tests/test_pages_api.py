from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from pages.models import Page, PageBlock
from tenants.models import Tenant


class PagesAPITestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a = self.tenant_a.tenants_workspace_set.first()
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()
        self.admin = User.objects.create_user(
            username="admin", password="test",
            tenant=self.tenant_a, workspace=self.workspace_a, role="admin",
        )
        self.editor = User.objects.create_user(
            username="editor", password="test",
            tenant=self.tenant_a, workspace=self.workspace_a, role="editor",
        )
        self.viewer = User.objects.create_user(
            username="viewer", password="test",
            tenant=self.tenant_a, workspace=self.workspace_a, role="viewer",
        )
        self.user_b = User.objects.create_user(
            username="user_b", password="test",
            tenant=self.tenant_b, workspace=self.workspace_b, role="admin",
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class PageAPITest(PagesAPITestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace_a, title="About Us")
        Page.objects.create(workspace=self.workspace_b, title="Other Page")

    def test_list_pages_filtered_by_tenant(self):
        self.login(self.admin)
        response = self.client.get("/api/pages/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["title"], "About Us")

    def test_create_page(self):
        self.login(self.editor)
        response = self.client.post("/api/pages/", {"title": "Contact"})
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        page = Page.objects.get(title="Contact")
        self.assertEqual(page.workspace, self.workspace_a)
        self.assertEqual(page.slug, "contact")

    def test_create_child_page(self):
        self.login(self.editor)
        response = self.client.post("/api/pages/", {
            "title": "Team", "parent": self.page.id,
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        child = Page.objects.get(title="Team")
        self.assertEqual(child.parent, self.page)

    def test_page_includes_nested_blocks(self):
        PageBlock.objects.create(
            page=self.page, block_type="text",
            content={"body": "Hello"}, order=0,
        )
        self.login(self.viewer)
        response = self.client.get(f"/api/pages/{self.page.id}/")
        self.assertEqual(len(response.data["blocks"]), 1)

    def test_viewer_cannot_create(self):
        self.login(self.viewer)
        response = self.client.post("/api/pages/", {"title": "Fail"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_delete(self):
        self.login(self.admin)
        response = self.client.delete(f"/api/pages/{self.page.id}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        # Soft delete: row still exists but has deleted_at set
        self.page.refresh_from_db()
        self.assertIsNotNone(self.page.deleted_at)
        # Excluded from default queryset
        self.assertFalse(Page.objects.filter(id=self.page.id).exists())
        # Still in all_objects
        self.assertTrue(Page.all_objects.filter(id=self.page.id).exists())

    def test_soft_deleted_page_excluded_from_list(self):
        self.login(self.admin)
        self.client.delete(f"/api/pages/{self.page.id}/")
        response = self.client.get("/api/pages/")
        self.assertEqual(response.data["count"], 0)

    def test_restore_soft_deleted_page(self):
        self.login(self.admin)
        self.client.delete(f"/api/pages/{self.page.id}/")
        response = self.client.post(f"/api/pages/{self.page.id}/restore/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.page.refresh_from_db()
        self.assertIsNone(self.page.deleted_at)
        # Back in list
        response = self.client.get("/api/pages/")
        self.assertEqual(response.data["count"], 1)

    def test_restore_non_deleted_page_returns_404(self):
        self.login(self.admin)
        response = self.client.post(f"/api/pages/{self.page.id}/restore/")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_blocks_survive_soft_delete(self):
        PageBlock.objects.create(
            page=self.page, block_type="text",
            content={"body": "Test"}, order=0,
        )
        self.login(self.admin)
        self.client.delete(f"/api/pages/{self.page.id}/")
        # Blocks still exist in DB
        self.assertEqual(PageBlock.objects.filter(page=self.page).count(), 1)
        # Restore the page, blocks come back
        self.client.post(f"/api/pages/{self.page.id}/restore/")
        response = self.client.get(f"/api/pages/{self.page.id}/")
        self.assertEqual(len(response.data["blocks"]), 1)

    def test_tenant_isolation(self):
        self.login(self.user_b)
        response = self.client.get("/api/pages/")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["title"], "Other Page")


class PageBlockAPITest(PagesAPITestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace_a, title="About Us")
        self.block = PageBlock.objects.create(
            page=self.page, block_type="text",
            content={"body": "Content"}, order=0,
        )

    def test_list_blocks_for_page(self):
        self.login(self.viewer)
        response = self.client.get(f"/api/pages/{self.page.id}/blocks/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)

    def test_create_block(self):
        self.login(self.editor)
        response = self.client.post(
            f"/api/pages/{self.page.id}/blocks/",
            {"block_type": "hero", "content": {"title": "Welcome"}, "order": 1},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.page.blocks.count(), 2)

    def test_tenant_isolation_on_nested(self):
        page_b = Page.objects.create(workspace=self.workspace_b, title="Other")
        PageBlock.objects.create(
            page=page_b, block_type="text", content={"body": "Other"},
        )
        self.login(self.viewer)
        response = self.client.get(f"/api/pages/{page_b.id}/blocks/")
        self.assertEqual(len(response.data), 0)

    def test_update_block(self):
        self.login(self.editor)
        response = self.client.patch(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/",
            {"content": {"body": "Updated"}},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.block.refresh_from_db()
        self.assertEqual(self.block.content["body"], "Updated")

    def test_admin_can_delete_block(self):
        self.login(self.admin)
        response = self.client.delete(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/"
        )
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
