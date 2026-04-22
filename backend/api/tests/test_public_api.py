from decimal import Decimal

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from services.models import (
    Service, ServiceCategory, ServiceCategoryTranslation, ServiceTranslation,
)
from tenants.models import Tenant


class PublicServicesAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.base_url = f"/api/public/{self.tenant.slug}/{self.workspace.slug}/services/"

        self.category = ServiceCategory.objects.create(workspace=self.workspace)
        ServiceCategoryTranslation.objects.create(
            category=self.category, workspace=self.workspace, locale="es",
            name="Pelo", slug="pelo",
        )

        self.service = Service.objects.create(
            workspace=self.workspace, duration_minutes=30,
            price=Decimal("25.00"), status="active", category=self.category,
        )
        ServiceTranslation.objects.create(
            service=self.service, workspace=self.workspace, locale="es",
            name="Corte", slug="corte",
        )

        draft = Service.objects.create(workspace=self.workspace, duration_minutes=60, status="draft")
        ServiceTranslation.objects.create(
            service=draft, workspace=self.workspace, locale="es",
            name="Draft", slug="draft",
        )

    def test_list_returns_only_active(self):
        res = self.client.get(self.base_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        slugs = [s["slug"] for s in res.json()]
        self.assertIn("corte", slugs)
        self.assertNotIn("draft", slugs)

    def test_list_has_no_ids_and_uses_slugs(self):
        res = self.client.get(self.base_url)
        item = res.json()[0]
        self.assertNotIn("id", item)
        self.assertNotIn("category", item)
        self.assertEqual(item["category_slug"], "pelo")
        self.assertEqual(item["category_name"], "Pelo")

    def test_detail_has_translations_inline(self):
        ServiceTranslation.objects.create(
            service=self.service, workspace=self.workspace, locale="en",
            name="Haircut", slug="haircut",
        )
        res = self.client.get(f"{self.base_url}corte/")
        data = res.json()
        self.assertEqual(data["name"], "Corte")
        self.assertEqual(data["translations"], [{"locale": "en", "slug": "haircut"}])

    def test_detail_404_for_unknown(self):
        res = self.client.get(f"{self.base_url}nothing/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_locale_specific_detail(self):
        ServiceTranslation.objects.create(
            service=self.service, workspace=self.workspace, locale="en",
            name="Haircut", slug="haircut",
        )
        res = self.client.get(f"/api/public/{self.tenant.slug}/{self.workspace.slug}/en/services/haircut/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["name"], "Haircut")


class PublicPagesAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.parent = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=self.parent, workspace=self.workspace, locale="es",
            slug="about", title="Acerca",
        )
        self.child = Page.objects.create(workspace=self.workspace, parent=self.parent, status="active")
        PageTranslation.objects.create(
            page=self.child, workspace=self.workspace, locale="es",
            slug="team", title="Equipo",
        )
        self.base = f"/api/public/{self.tenant.slug}/{self.workspace.slug}"

    def test_list_excludes_service_type(self):
        service = Service.objects.create(workspace=self.workspace, duration_minutes=30, status="active")
        landing = Page.objects.create(
            workspace=self.workspace, type="service", linked_service=service, status="active",
        )
        PageTranslation.objects.create(
            page=landing, workspace=self.workspace, locale="es",
            slug="landing", title="Landing",
        )
        res = self.client.get(f"{self.base}/es/pages/")
        slugs = {p["slug"] for p in res.json()}
        self.assertIn("about", slugs)
        self.assertIn("team", slugs)
        self.assertNotIn("landing", slugs)

    def test_detail_resolves_parent_slug(self):
        res = self.client.get(f"{self.base}/es/pages/team/")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["parent_slug"], "about")
        self.assertNotIn("id", data)

    def test_detail_has_blocks_with_no_ids(self):
        block = PageBlock.objects.create(page=self.child, block_type="text", order=0)
        PageBlockTranslation.objects.create(
            block=block, locale="es", content={"body": "Hola"},
        )
        res = self.client.get(f"{self.base}/es/pages/team/")
        data = res.json()
        self.assertEqual(len(data["blocks"]), 1)
        b = data["blocks"][0]
        self.assertNotIn("id", b)
        self.assertEqual(b["content"], {"body": "Hola"})

    def test_block_hidden_when_disabled_locales_includes(self):
        block = PageBlock.objects.create(
            page=self.child, block_type="text", order=0, disabled_locales=["es"],
        )
        PageBlockTranslation.objects.create(block=block, locale="es", content={"body": "x"})
        res = self.client.get(f"{self.base}/es/pages/team/")
        self.assertEqual(len(res.json()["blocks"]), 0)

    def test_block_content_fallback_to_default_locale(self):
        PageTranslation.objects.create(
            page=self.child, workspace=self.workspace, locale="en",
            slug="team-en", title="Team EN",
        )
        block = PageBlock.objects.create(page=self.child, block_type="text", order=0)
        PageBlockTranslation.objects.create(block=block, locale="es", content={"body": "Hola"})
        res = self.client.get(f"{self.base}/en/pages/team-en/")
        data = res.json()
        self.assertEqual(data["blocks"][0]["content"], {"body": "Hola"})
        self.assertIn(str(block.id), data["fallback_locales"])
        self.assertEqual(data["fallback_locales"][str(block.id)], "es")

    def test_translations_endpoint(self):
        PageTranslation.objects.create(
            page=self.child, workspace=self.workspace, locale="en",
            slug="team-en", title="Team EN",
        )
        res = self.client.get(f"{self.base}/pages/team/translations/")
        self.assertEqual(res.status_code, 200)
        locales = {t["locale"] for t in res.json()}
        self.assertEqual(locales, {"es", "en"})


class PublicDynamicBlockContentTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.save()
        self.category = ServiceCategory.objects.create(workspace=self.workspace)
        ServiceCategoryTranslation.objects.create(
            category=self.category, workspace=self.workspace, locale="es",
            name="Cortes", slug="cortes",
        )
        self.service = Service.objects.create(workspace=self.workspace, duration_minutes=30, status="active")
        ServiceTranslation.objects.create(
            service=self.service, workspace=self.workspace, locale="es",
            name="Corte", slug="corte",
        )
        self.page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="servicios", title="Servicios",
        )
        self.base = f"/api/public/{self.tenant.slug}/{self.workspace.slug}"

    def test_service_list_category_id_becomes_slug(self):
        block = PageBlock.objects.create(page=self.page, block_type="service_list", order=0)
        PageBlockTranslation.objects.create(
            block=block, locale="es",
            content={"category_id": str(self.category.id), "title": "All"},
        )
        res = self.client.get(f"{self.base}/es/pages/servicios/")
        b = res.json()["blocks"][0]
        self.assertNotIn("category_id", b["content"])
        self.assertEqual(b["content"]["category_slug"], "cortes")

    def test_booking_service_id_becomes_slug(self):
        block = PageBlock.objects.create(page=self.page, block_type="booking", order=0)
        PageBlockTranslation.objects.create(
            block=block, locale="es",
            content={"service_id": str(self.service.id)},
        )
        res = self.client.get(f"{self.base}/es/pages/servicios/")
        b = res.json()["blocks"][0]
        self.assertNotIn("service_id", b["content"])
        self.assertEqual(b["content"]["service_slug"], "corte")
