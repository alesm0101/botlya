from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from pages.models import Page, PageBlock
from services.models import Service, ServiceBlock
from tenants.models import Tenant


class PageI18nTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.user = User.objects.create_user(
            username="admin", password="test",
            tenant=self.tenant, workspace=self.workspace, role="admin",
        )
        self.client.force_login(self.user)
        self.page_es = Page.objects.create(
            workspace=self.workspace, title="Inicio", status="active", locale="es",
        )
        PageBlock.objects.create(page=self.page_es, block_type="text", content={"body": "Hola"}, order=0)

    def test_list_filters_by_default_locale(self):
        Page.objects.create(workspace=self.workspace, title="Home", status="active", locale="en")
        res = self.client.get("/api/pages/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        titles = [p["title"] for p in res.json()["results"]]
        self.assertIn("Inicio", titles)
        self.assertNotIn("Home", titles)

    def test_list_filter_by_locale_param(self):
        Page.objects.create(workspace=self.workspace, title="Home", status="active", locale="en")
        res = self.client.get("/api/pages/?locale=en")
        titles = [p["title"] for p in res.json()["results"]]
        self.assertIn("Home", titles)
        self.assertNotIn("Inicio", titles)

    def test_list_locale_all(self):
        Page.objects.create(workspace=self.workspace, title="Home", status="active", locale="en")
        res = self.client.get("/api/pages/?locale=all")
        self.assertEqual(len(res.json()["results"]), 2)

    def test_translate_clones_page_with_blocks(self):
        res = self.client.post(f"/api/pages/{self.page_es.id}/translate/", {"locale": "en"})
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        data = res.json()
        self.assertEqual(data["locale"], "en")
        self.assertEqual(data["title"], "Inicio")
        self.assertEqual(data["translation_group"], str(self.page_es.translation_group))
        new_page = Page.objects.get(pk=data["id"])
        self.assertEqual(new_page.blocks.count(), 1)
        self.assertEqual(new_page.blocks.first().content, {"body": "Hola"})

    def test_translate_rejects_duplicate_locale(self):
        self.client.post(f"/api/pages/{self.page_es.id}/translate/", {"locale": "en"})
        res = self.client.post(f"/api/pages/{self.page_es.id}/translate/", {"locale": "en"})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_translate_rejects_unsupported_locale(self):
        res = self.client.post(f"/api/pages/{self.page_es.id}/translate/", {"locale": "fr"})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_translations_endpoint(self):
        self.client.post(f"/api/pages/{self.page_es.id}/translate/", {"locale": "en"})
        res = self.client.get(f"/api/pages/{self.page_es.id}/translations/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        locales = {t["locale"] for t in res.json()}
        self.assertEqual(locales, {"es", "en"})


class ServiceI18nTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.user = User.objects.create_user(
            username="admin", password="test",
            tenant=self.tenant, workspace=self.workspace, role="admin",
        )
        self.client.force_login(self.user)
        self.service_es = Service.objects.create(
            workspace=self.workspace, name="Corte", duration_minutes=30,
            status="active", locale="es",
        )
        ServiceBlock.objects.create(
            service=self.service_es, block_type="hero",
            content={"title": "Bienvenido"}, order=0,
        )

    def test_translate_clones_service_with_blocks(self):
        res = self.client.post(f"/api/services/{self.service_es.id}/translate/", {"locale": "en"})
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        data = res.json()
        self.assertEqual(data["locale"], "en")
        self.assertEqual(data["name"], "Corte")
        new_svc = Service.objects.get(pk=data["id"])
        self.assertEqual(new_svc.blocks.count(), 1)

    def test_translations_endpoint(self):
        self.client.post(f"/api/services/{self.service_es.id}/translate/", {"locale": "en"})
        res = self.client.get(f"/api/services/{self.service_es.id}/translations/")
        locales = {t["locale"] for t in res.json()}
        self.assertEqual(locales, {"es", "en"})


class PublicI18nTests(TestCase):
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

    def test_public_list_with_locale(self):
        res = self.client.get(f"{self.base}/en/services/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        names = [s["name"] for s in res.json()]
        self.assertIn("Haircut", names)
        self.assertNotIn("Corte", names)

    def test_public_list_default_locale(self):
        res = self.client.get(f"{self.base}/services/")
        names = [s["name"] for s in res.json()]
        self.assertIn("Corte", names)
        self.assertNotIn("Haircut", names)

    def test_public_detail_with_locale(self):
        res = self.client.get(f"{self.base}/en/services/haircut/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.json()["name"], "Haircut")

    def test_public_translations(self):
        res = self.client.get(f"{self.base}/services/corte/translations/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        locales = {t["locale"] for t in res.json()}
        self.assertEqual(locales, {"es", "en"})
