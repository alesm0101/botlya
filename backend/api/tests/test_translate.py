from unittest import mock

from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from core import translator
from pages.models import Page, PageBlock
from services.models import Service, ServiceBlock
from tenants.models import Tenant


def _fake_translate_uppercase(strings, source_locale, target_locale):
    return [s.upper() if isinstance(s, str) and s.strip() else s for s in strings]


def _fake_translate_error(strings, source_locale, target_locale):
    raise translator.TranslationError("boom")


class PageTranslateTests(TestCase):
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
        self.page = Page.objects.create(
            workspace=self.workspace, title="Inicio", subtitle="Bienvenido",
            description="Hola mundo", short_description="Saludo",
            meta_title="Inicio SEO", meta_description="Meta desc",
            status="active", locale="es",
        )
        PageBlock.objects.create(
            page=self.page, block_type="hero",
            content={"title": "Hola", "body": "Texto hero", "cta_label": "Clic"},
            order=0,
        )
        PageBlock.objects.create(
            page=self.page, block_type="text",
            content={"body": "Contenido"}, order=1,
        )

    def test_skip_translation_clones_entity_and_blocks(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/translate/",
            data={"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_id = res.json()["id"]
        self.assertNotEqual(new_id, self.page.id)
        new_page = Page.objects.get(pk=new_id)
        self.assertEqual(new_page.locale, "en")
        self.assertEqual(new_page.status, "draft")
        self.assertEqual(new_page.translation_group, self.page.translation_group)
        self.assertEqual(new_page.title, "Inicio")
        self.assertEqual(new_page.blocks.count(), 2)
        hero = new_page.blocks.get(block_type="hero")
        self.assertEqual(hero.content["title"], "Hola")

    def test_translate_without_api_key_returns_502_and_rolls_back(self):
        before_count = Page.objects.count()
        before_blocks = PageBlock.objects.count()
        with mock.patch.dict("os.environ", {"DEEPL_API_KEY": ""}, clear=False):
            res = self.client.post(
                f"/api/pages/{self.page.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_502_BAD_GATEWAY)
        self.assertEqual(res.json()["error"], "translation_failed")
        self.assertEqual(Page.objects.count(), before_count)
        self.assertEqual(PageBlock.objects.count(), before_blocks)

    def test_translate_with_mocked_api_translates_fields(self):
        with mock.patch.object(translator, "translate_batch", _fake_translate_uppercase), \
                mock.patch("api.translate.translate_batch", _fake_translate_uppercase):
            res = self.client.post(
                f"/api/pages/{self.page.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_page = Page.objects.get(pk=res.json()["id"])
        self.assertEqual(new_page.title, "INICIO")
        self.assertEqual(new_page.subtitle, "BIENVENIDO")
        hero = new_page.blocks.get(block_type="hero")
        self.assertEqual(hero.content["title"], "HOLA")
        self.assertEqual(hero.content["body"], "TEXTO HERO")

    def test_translate_provider_error_rolls_back(self):
        before_count = Page.objects.count()
        with mock.patch("api.translate.translate_batch", _fake_translate_error):
            res = self.client.post(
                f"/api/pages/{self.page.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_502_BAD_GATEWAY)
        self.assertEqual(Page.objects.count(), before_count)

    def test_translate_duplicate_locale_rejected(self):
        Page.objects.create(
            workspace=self.workspace, title="Home", status="draft",
            locale="en", translation_group=self.page.translation_group,
        )
        res = self.client.post(
            f"/api/pages/{self.page.id}/translate/",
            data={"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.json()["error"], "translation_exists")

    def test_translate_locale_not_in_supported_rejected(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/translate/",
            data={"locale": "fr", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_translate_same_locale_rejected(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/translate/",
            data={"locale": "es", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)


class ServiceTranslateTests(TestCase):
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
        self.service = Service.objects.create(
            workspace=self.workspace, name="Corte", subtitle="Rápido",
            description="Un corte de pelo", short_description="Corto",
            duration_minutes=30, price="15.00", price_type="fixed",
            status="active", locale="es",
        )
        ServiceBlock.objects.create(
            service=self.service, block_type="hero",
            content={"title": "Bienvenido", "body": "Descripción"}, order=0,
        )
        ServiceBlock.objects.create(
            service=self.service, block_type="faq",
            content={"items": [
                {"question": "Duración", "answer": "30 minutos"},
                {"question": "Precio", "answer": "Quince euros"},
            ]}, order=1,
        )

    def test_skip_translation_clones_service_preserving_price_and_duration(self):
        res = self.client.post(
            f"/api/services/{self.service.id}/translate/",
            data={"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_service = Service.objects.get(pk=res.json()["id"])
        self.assertEqual(new_service.locale, "en")
        self.assertEqual(new_service.status, "draft")
        self.assertEqual(str(new_service.price), "15.00")
        self.assertEqual(new_service.duration_minutes, 30)
        self.assertEqual(new_service.price_type, "fixed")
        self.assertEqual(new_service.blocks.count(), 2)

    def test_translate_with_mocked_api_translates_entity_and_faq_items(self):
        with mock.patch("api.translate.translate_batch", _fake_translate_uppercase):
            res = self.client.post(
                f"/api/services/{self.service.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_service = Service.objects.get(pk=res.json()["id"])
        self.assertEqual(new_service.name, "CORTE")
        faq = new_service.blocks.get(block_type="faq")
        self.assertEqual(faq.content["items"][0]["question"], "DURACIÓN")
        self.assertEqual(faq.content["items"][1]["answer"], "QUINCE EUROS")

    def test_translate_without_api_key_rolls_back(self):
        before = Service.objects.count()
        with mock.patch.dict("os.environ", {"DEEPL_API_KEY": ""}, clear=False):
            res = self.client.post(
                f"/api/services/{self.service.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_502_BAD_GATEWAY)
        self.assertEqual(Service.objects.count(), before)


class TranslatorBatchTests(TestCase):
    def test_empty_strings_short_circuit_without_api_call(self):
        with mock.patch("core.translator._call_deepl") as fake_call:
            result = translator.translate_batch(["", "   ", ""], "es", "en")
        self.assertEqual(result, ["", "   ", ""])
        fake_call.assert_not_called()

    def test_missing_api_key_raises(self):
        with mock.patch.dict("os.environ", {"DEEPL_API_KEY": ""}, clear=False):
            with self.assertRaises(translator.TranslationError):
                translator.translate_batch(["hola"], "es", "en")

    @override_settings(DEEPL_API_KEY="test-key")
    def test_successful_batch_preserves_order_and_empty_entries(self):
        def fake_call(texts, api_key, src, tgt):
            return [t.upper() for t in texts]
        with mock.patch.dict("os.environ", {"DEEPL_API_KEY": "test-key"}, clear=False), \
                mock.patch("core.translator._call_deepl", side_effect=fake_call):
            result = translator.translate_batch(["hola", "", "mundo"], "es", "en")
        self.assertEqual(result, ["HOLA", "", "MUNDO"])
