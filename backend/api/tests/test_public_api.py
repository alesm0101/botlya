from decimal import Decimal

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from pages.models import Page, PageBlock
from services.models import Service, ServiceCategory
from tenants.models import Tenant


class PublicServicesAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.base_url = f"/api/public/{self.tenant.slug}/{self.workspace.slug}/services/"

        self.category = ServiceCategory.objects.create(
            workspace=self.workspace, name="Hair"
        )
        self.active_service = Service.objects.create(
            workspace=self.workspace,
            name="Haircut",
            duration_minutes=30,
            price=Decimal("25.00"),
            status="active",
            category=self.category,
        )
        self.draft_service = Service.objects.create(
            workspace=self.workspace, name="Draft Service",
            duration_minutes=60, status="draft",
        )
        self.archived_service = Service.objects.create(
            workspace=self.workspace, name="Old Service",
            duration_minutes=45, status="archived",
        )

    def test_list_returns_only_active(self):
        res = self.client.get(self.base_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        names = [s["name"] for s in res.json()]
        self.assertIn("Haircut", names)
        self.assertNotIn("Draft Service", names)
        self.assertNotIn("Old Service", names)

    def test_list_includes_category_slug_and_name(self):
        res = self.client.get(self.base_url)
        service = res.json()[0]
        self.assertEqual(service["category_slug"], "hair")
        self.assertEqual(service["category_name"], "Hair")

    def test_list_does_not_leak_internal_fields(self):
        res = self.client.get(self.base_url)
        service = res.json()[0]
        self.assertNotIn("id", service)
        self.assertNotIn("category", service)
        self.assertNotIn("workspace", service)
        self.assertNotIn("status", service)
        self.assertNotIn("auto_confirm", service)

    def test_detail_returns_service_without_blocks(self):
        url = f"{self.base_url}haircut/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertEqual(body["name"], "Haircut")
        self.assertIn("landing_page_slug", body)
        self.assertNotIn("landing_page_id", body)
        self.assertNotIn("id", body)
        self.assertNotIn("category", body)
        self.assertNotIn("blocks", body)
        self.assertNotIn("meta_title", body)
        self.assertNotIn("meta_description", body)
        self.assertIn("translations", body)

    def test_detail_404_for_draft(self):
        url = f"{self.base_url}draft-service/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_detail_404_for_archived(self):
        url = f"{self.base_url}old-service/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_404_for_invalid_tenant(self):
        res = self.client.get("/api/public/nonexistent/default/services/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_404_for_invalid_workspace(self):
        res = self.client.get(f"/api/public/{self.tenant.slug}/nonexistent/services/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_workspace_isolation(self):
        tenant_b = Tenant.objects.create(name="Other Corp")
        workspace_b = tenant_b.tenants_workspace_set.first()
        Service.objects.create(
            workspace=workspace_b, name="Other Service",
            duration_minutes=30, status="active",
        )
        res = self.client.get(self.base_url)
        names = [s["name"] for s in res.json()]
        self.assertNotIn("Other Service", names)

    def test_no_auth_required(self):
        self.client.logout()
        res = self.client.get(self.base_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)

    def test_detail_landing_page_slug_resolved(self):
        landing = Page.objects.create(
            workspace=self.workspace, title="Haircut Landing",
            slug="haircut-landing", status="active",
            locale=self.active_service.locale, type="service",
            linked_service=self.active_service,
        )
        res = self.client.get(f"{self.base_url}haircut/")
        self.assertEqual(res.json()["landing_page_slug"], landing.slug)


class PublicServicesTranslationsShapeTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.service_es = Service.objects.create(
            workspace=self.workspace, name="Corte", slug="corte",
            duration_minutes=30, status="active", locale="es",
        )
        self.service_en = Service.objects.create(
            workspace=self.workspace, name="Haircut", slug="haircut",
            duration_minutes=30, status="active", locale="en",
            translation_group=self.service_es.translation_group,
        )
        self.base = f"/api/public/{self.tenant.slug}/{self.workspace.slug}"

    def test_detail_translations_inline(self):
        res = self.client.get(f"{self.base}/es/services/corte/")
        self.assertEqual(res.json()["translations"], [{"locale": "en", "slug": "haircut"}])


class PublicPagesEndpointTests(TestCase):
    """The new public page endpoints return slug-based payloads."""

    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.parent = Page.objects.create(
            workspace=self.workspace, title="Sobre nosotros", slug="about",
            status="active", locale="es", type="page",
        )
        self.child = Page.objects.create(
            workspace=self.workspace, title="Equipo", slug="team",
            parent=self.parent, status="active", locale="es", type="page",
        )
        self.child_en = Page.objects.create(
            workspace=self.workspace, title="Team", slug="team-en",
            status="active", locale="en", type="page",
            translation_group=self.child.translation_group,
        )
        PageBlock.objects.create(
            page=self.child, block_type="text",
            content={"body": "Hola"}, order=0,
        )
        self.base = f"/api/public/{self.tenant.slug}/{self.workspace.slug}"

    def test_list_excludes_service_type_pages(self):
        service = Service.objects.create(
            workspace=self.workspace, name="S", slug="s",
            duration_minutes=30, status="active", locale="es",
        )
        Page.objects.create(
            workspace=self.workspace, title="Service Landing", slug="service-landing",
            status="active", locale="es", type="service", linked_service=service,
        )
        res = self.client.get(f"{self.base}/es/pages/")
        slugs = {p["slug"] for p in res.json()}
        self.assertIn("about", slugs)
        self.assertIn("team", slugs)
        self.assertNotIn("service-landing", slugs)

    def test_list_shape_has_no_ids(self):
        res = self.client.get(f"{self.base}/es/pages/")
        for page in res.json():
            self.assertNotIn("id", page)
            self.assertNotIn("workspace", page)
            self.assertNotIn("parent", page)
            self.assertIn("slug", page)

    def test_detail_returns_blocks_without_ids(self):
        res = self.client.get(f"{self.base}/es/pages/team/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        data = res.json()
        self.assertNotIn("id", data)
        self.assertNotIn("workspace", data)
        self.assertNotIn("translation_group", data)
        self.assertEqual(data["parent_slug"], "about")
        self.assertIsNone(data["linked_service_slug"])
        self.assertEqual(len(data["blocks"]), 1)
        block = data["blocks"][0]
        self.assertNotIn("id", block)
        self.assertEqual(block["block_type"], "text")
        self.assertEqual(block["order"], 0)

    def test_detail_includes_translations(self):
        res = self.client.get(f"{self.base}/es/pages/team/")
        self.assertEqual(res.json()["translations"], [{"locale": "en", "slug": "team-en"}])

    def test_translations_endpoint(self):
        res = self.client.get(f"{self.base}/pages/team/translations/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        locales = {t["locale"] for t in res.json()}
        self.assertEqual(locales, {"es", "en"})

    def test_default_locale_fallback(self):
        res = self.client.get(f"{self.base}/pages/")
        slugs = {p["slug"] for p in res.json()}
        self.assertIn("team", slugs)
        self.assertNotIn("team-en", slugs)

    def test_detail_404_for_service_type_page(self):
        service = Service.objects.create(
            workspace=self.workspace, name="S", slug="s",
            duration_minutes=30, status="active", locale="es",
        )
        Page.objects.create(
            workspace=self.workspace, title="Landing", slug="landing",
            status="active", locale="es", type="service", linked_service=service,
        )
        res = self.client.get(f"{self.base}/es/pages/landing/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)


class PublicBlockContentRewriteTests(TestCase):
    """Dynamic block content must be rewritten id→slug at serialization."""

    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.save()
        self.category = ServiceCategory.objects.create(
            workspace=self.workspace, name="Cuts", slug="cuts",
        )
        self.service = Service.objects.create(
            workspace=self.workspace, name="Corte", slug="corte",
            duration_minutes=30, status="active", locale="es",
        )
        self.page = Page.objects.create(
            workspace=self.workspace, title="Servicios", slug="servicios",
            status="active", locale="es", type="page",
        )
        self.base = f"/api/public/{self.tenant.slug}/{self.workspace.slug}"

    def test_service_list_category_id_becomes_slug(self):
        PageBlock.objects.create(
            page=self.page, block_type="service_list",
            content={"category_id": str(self.category.id), "title": "All"},
            order=0,
        )
        res = self.client.get(f"{self.base}/es/pages/servicios/")
        block = res.json()["blocks"][0]
        self.assertNotIn("category_id", block["content"])
        self.assertEqual(block["content"]["category_slug"], "cuts")
        self.assertEqual(block["content"]["title"], "All")

    def test_booking_service_id_becomes_slug(self):
        PageBlock.objects.create(
            page=self.page, block_type="booking",
            content={"service_id": str(self.service.id), "title": "Book"},
            order=0,
        )
        res = self.client.get(f"{self.base}/es/pages/servicios/")
        block = res.json()["blocks"][0]
        self.assertNotIn("service_id", block["content"])
        self.assertEqual(block["content"]["service_slug"], "corte")

    def test_stale_ids_resolve_to_null_slug(self):
        PageBlock.objects.create(
            page=self.page, block_type="booking",
            content={"service_id": "00000000-0000-0000-0000-000000000000"},
            order=0,
        )
        res = self.client.get(f"{self.base}/es/pages/servicios/")
        block = res.json()["blocks"][0]
        self.assertIsNone(block["content"]["service_slug"])

    def test_service_detail_materializes_linked_service(self):
        from api.serializers import PublicPageSerializer
        landing = Page.objects.create(
            workspace=self.workspace, title="Corte Landing", slug="corte-landing",
            status="active", locale="es", type="service", linked_service=self.service,
        )
        PageBlock.objects.create(
            page=landing, block_type="service_detail", content={}, order=0,
        )
        data = PublicPageSerializer(landing).data
        block_content = data["blocks"][0]["content"]
        self.assertIn("service", block_content)
        self.assertEqual(block_content["service"]["slug"], "corte")
        self.assertEqual(block_content["service"]["name"], "Corte")
