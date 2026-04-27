from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from core.tests.factories import create_user_with_membership
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from tenants.models import Tenant


class PagesAPITestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Tenant A")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.admin = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="test", tenant=self.tenant,
        )
        self.editor = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="editor", password="test", tenant=self.tenant,
        )
        self.viewer = create_user_with_membership(
            workspace=self.workspace, role="viewer",
            username="viewer", password="test", tenant=self.tenant,
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class PageCRUDTest(PagesAPITestBase):
    def test_create_canonical_page(self):
        self.login(self.admin)
        res = self.client.post(
            "/api/pages/",
            {"type": "page", "order": 0, "status": "draft"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)
        self.assertIn("translations", res.data)
        self.assertEqual(res.data["translations"], [])

    def test_list_and_retrieve(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.viewer)
        res = self.client.get("/api/pages/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], 1)
        detail = self.client.get(f"/api/pages/{page.id}/").json()
        self.assertEqual(detail["translations"][0]["slug"], "hola")

    def test_viewer_cannot_create(self):
        self.login(self.viewer)
        res = self.client.post("/api/pages/", {"status": "draft"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class PageTranslationNestedTest(PagesAPITestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)

    def test_create_translation(self):
        self.login(self.admin)
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/",
            {"locale": "es", "slug": "hola", "title": "Hola"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["locale"], "es")

    def test_cannot_create_duplicate_locale(self):
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.admin)
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/",
            {"locale": "es", "slug": "another", "title": "Another"},
            format="json",
        )
        self.assertEqual(res.status_code, 400)

    def test_update_translation_by_locale(self):
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.admin)
        res = self.client.patch(
            f"/api/pages/{self.page.id}/translations/es/",
            {"title": "Nuevo título"},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["title"], "Nuevo título")

    def test_cannot_delete_default_locale(self):
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.admin)
        res = self.client.delete(f"/api/pages/{self.page.id}/translations/es/")
        self.assertEqual(res.status_code, 400)


class PageBlockTranslationTest(PagesAPITestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        self.block = PageBlock.objects.create(page=self.page, block_type="text", order=0)

    def test_create_block_translation(self):
        self.login(self.admin)
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/translations/",
            {"locale": "es", "content": {"body": "Hola"}},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["content"], {"body": "Hola"})

    def test_block_with_disabled_locales(self):
        block2 = PageBlock.objects.create(
            page=self.page, block_type="text", order=1, disabled_locales=["en"],
        )
        self.login(self.admin)
        res = self.client.get(f"/api/pages/{self.page.id}/blocks/")
        blocks = res.json()
        matches = [b for b in blocks if b["id"] == str(block2.id)]
        self.assertEqual(matches[0]["disabled_locales"], ["en"])
