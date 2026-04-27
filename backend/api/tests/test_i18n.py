from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from pages.models import Page, PageTranslation
from services.models import Service, ServiceTranslation
from tenants.models import Tenant


class PublicI18nTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.service = Service.objects.create(
            workspace=self.workspace, duration_minutes=30, status="active",
        )
        ServiceTranslation.objects.create(
            service=self.service, workspace=self.workspace, locale="es",
            slug="corte", name="Corte",
        )
        ServiceTranslation.objects.create(
            service=self.service, workspace=self.workspace, locale="en",
            slug="haircut", name="Haircut",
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
