from django.test import TestCase
from rest_framework.test import APIClient

from core.tests.factories import create_user_with_membership
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from services.models import Service, ServiceTranslation
from tenants.models import Tenant


class TranslateTestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.admin = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="x", tenant=self.tenant,
        )
        self.client.force_login(self.admin)


class PageTranslateTest(TranslateTestBase):
    def test_skip_translation_clones_text_verbatim(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio", subtitle="Bienvenido",
        )
        block = PageBlock.objects.create(page=page, block_type="text", order=0)
        PageBlockTranslation.objects.create(
            block=block, locale="es", content={"body": "<p>Hola</p>"},
        )
        res = self.client.post(
            f"/api/pages/{page.id}/translate/",
            {"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        tr = PageTranslation.objects.get(page=page, locale="en")
        self.assertEqual(tr.title, "Inicio")
        block_tr = PageBlockTranslation.objects.get(block=block, locale="en")
        self.assertEqual(block_tr.content["body"], "<p>Hola</p>")

    def test_translation_exists_returns_409(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio",
        )
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            slug="home", title="Home",
        )
        res = self.client.post(
            f"/api/pages/{page.id}/translate/",
            {"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["error"], "translation_exists")

    def test_block_skipped_when_not_enabled(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio",
        )
        block = PageBlock.objects.create(
            page=page, block_type="text", order=0, disabled_locales=["en"],
        )
        PageBlockTranslation.objects.create(block=block, locale="es", content={"body": "Hola"})
        res = self.client.post(
            f"/api/pages/{page.id}/translate/",
            {"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        self.assertFalse(PageBlockTranslation.objects.filter(block=block, locale="en").exists())


class ServiceTranslateTest(TranslateTestBase):
    def test_skip_translation_creates_service_translation(self):
        service = Service.objects.create(workspace=self.workspace, duration_minutes=30, status="active")
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es",
            slug="corte", name="Corte",
        )
        res = self.client.post(
            f"/api/services/{service.id}/translate/",
            {"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        tr = ServiceTranslation.objects.get(service=service, locale="en")
        self.assertEqual(tr.name, "Corte")
