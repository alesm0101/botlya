from unittest import mock

from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from core import translator
from pages.models import Page, PageBlock
from services.models import Service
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
            status="active", locale="es", type="page",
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
        new_page = Page.objects.get(pk=new_id)
        self.assertEqual(new_page.locale, "en")
        self.assertEqual(new_page.status, "draft")
        self.assertEqual(new_page.translation_group, self.page.translation_group)
        self.assertEqual(new_page.title, "Inicio")
        self.assertEqual(new_page.blocks.count(), 2)

    def test_translate_without_api_key_returns_502_and_rolls_back(self):
        before_pages = Page.objects.count()
        before_blocks = PageBlock.objects.count()
        with mock.patch.dict("os.environ", {"DEEPL_API_KEY": ""}, clear=False):
            res = self.client.post(
                f"/api/pages/{self.page.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_502_BAD_GATEWAY)
        self.assertEqual(res.json()["error"], "translation_failed")
        self.assertEqual(Page.objects.count(), before_pages)
        self.assertEqual(PageBlock.objects.count(), before_blocks)

    def test_translate_with_mocked_api_translates_fields(self):
        with mock.patch("api.translate.translate_batch", _fake_translate_uppercase):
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

    def test_translate_service_page_requires_translated_service(self):
        service_es = Service.objects.create(
            workspace=self.workspace, name="Corte", slug="corte",
            duration_minutes=30, status="active", locale="es",
        )
        landing_es = Page.objects.create(
            workspace=self.workspace, title="Landing Corte", slug="landing-corte",
            type="service", linked_service=service_es, locale="es",
        )
        before = Page.objects.count()
        res = self.client.post(
            f"/api/pages/{landing_es.id}/translate/",
            data={"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.json()["error"], "linked_service_not_translated")
        self.assertEqual(Page.objects.count(), before)

    def test_translate_service_page_succeeds_when_service_translation_exists(self):
        service_es = Service.objects.create(
            workspace=self.workspace, name="Corte", slug="corte",
            duration_minutes=30, status="active", locale="es",
        )
        service_en = Service.objects.create(
            workspace=self.workspace, name="Haircut", slug="haircut",
            duration_minutes=30, status="active", locale="en",
            translation_group=service_es.translation_group,
        )
        landing_es = Page.objects.create(
            workspace=self.workspace, title="Landing Corte", slug="landing-corte",
            type="service", linked_service=service_es, locale="es",
        )
        res = self.client.post(
            f"/api/pages/{landing_es.id}/translate/",
            data={"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_page = Page.objects.get(pk=res.json()["id"])
        self.assertEqual(new_page.type, "service")
        self.assertEqual(new_page.linked_service_id, service_en.id)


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

    def test_skip_translation_clones_service_without_blocks(self):
        res = self.client.post(
            f"/api/services/{self.service.id}/translate/",
            data={"locale": "en", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        body = res.json()
        new_service = Service.objects.get(pk=body["id"])
        self.assertEqual(new_service.locale, "en")
        self.assertEqual(new_service.status, "draft")
        self.assertEqual(str(new_service.price), "15.00")
        self.assertEqual(new_service.duration_minutes, 30)
        self.assertNotIn("blocks", body)

    def test_translate_with_mocked_api(self):
        with mock.patch("api.translate.translate_batch", _fake_translate_uppercase):
            res = self.client.post(
                f"/api/services/{self.service.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_service = Service.objects.get(pk=res.json()["id"])
        self.assertEqual(new_service.name, "CORTE")
        self.assertEqual(new_service.subtitle, "RÁPIDO")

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

    def test_translate_cascades_linked_page_clone(self):
        landing = Page.objects.create(
            workspace=self.workspace, title="Corte Landing", slug="corte-landing",
            type="service", linked_service=self.service, locale="es",
        )
        PageBlock.objects.create(
            page=landing, block_type="hero",
            content={"title": "Bienvenido", "body": "Texto"}, order=0,
        )
        with mock.patch("api.translate.translate_batch", _fake_translate_uppercase):
            res = self.client.post(
                f"/api/services/{self.service.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_service = Service.objects.get(pk=res.json()["id"])
        new_landing = Page.objects.filter(
            workspace=self.workspace, type="service", linked_service=new_service, locale="en",
        ).first()
        self.assertIsNotNone(new_landing)
        self.assertEqual(new_landing.title, "CORTE LANDING")
        self.assertEqual(new_landing.blocks.count(), 1)
        hero = new_landing.blocks.get(block_type="hero")
        self.assertEqual(hero.content["title"], "BIENVENIDO")

    def test_translate_without_linked_page_does_not_create_page(self):
        with mock.patch("api.translate.translate_batch", _fake_translate_uppercase):
            res = self.client.post(
                f"/api/services/{self.service.id}/translate/",
                data={"locale": "en"},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_service = Service.objects.get(pk=res.json()["id"])
        self.assertFalse(new_service.linked_pages.exists())


class PageLinkedServiceValidationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es"]
        self.workspace.save()
        self.user = User.objects.create_user(
            username="admin", password="test",
            tenant=self.tenant, workspace=self.workspace, role="admin",
        )
        self.client.force_login(self.user)
        self.service = Service.objects.create(
            workspace=self.workspace, name="Corte", slug="corte",
            duration_minutes=30, status="active", locale="es",
        )

    def test_service_type_requires_linked_service(self):
        res = self.client.post(
            "/api/pages/",
            data={"title": "Landing", "type": "service", "locale": "es"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("linked_service", res.json())

    def test_page_created_with_linked_service(self):
        res = self.client.post(
            "/api/pages/",
            data={"title": "Landing", "type": "service", "locale": "es", "linked_service": self.service.id},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.json()["linked_service"], str(self.service.id))

    def test_unique_landing_per_service_locale(self):
        Page.objects.create(
            workspace=self.workspace, title="First", slug="first",
            type="service", linked_service=self.service, locale="es",
        )
        res = self.client.post(
            "/api/pages/",
            data={"title": "Second", "type": "service", "locale": "es", "linked_service": self.service.id},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_service_landing_inherits_sibling_translation_group(self):
        """Creating a landing for a service whose sibling already has a landing
        must inherit the sibling's translation_group so they're linked as
        translations of each other."""
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        service_en = Service.objects.create(
            workspace=self.workspace, name="Haircut", slug="haircut",
            duration_minutes=30, status="active", locale="en",
            translation_group=self.service.translation_group,
        )
        existing_landing_es = Page.objects.create(
            workspace=self.workspace, title="Corte Landing", slug="corte-landing",
            type="service", linked_service=self.service, locale="es",
        )
        res = self.client.post(
            "/api/pages/",
            data={
                "title": "Haircut Landing",
                "type": "service",
                "locale": "en",
                "linked_service": service_en.id,
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_landing = Page.objects.get(pk=res.json()["id"])
        self.assertEqual(new_landing.translation_group, existing_landing_es.translation_group)

    def test_service_landing_without_sibling_gets_new_translation_group(self):
        """A standalone service's landing just gets a fresh translation_group."""
        res = self.client.post(
            "/api/pages/",
            data={
                "title": "Corte Landing",
                "type": "service",
                "locale": "es",
                "linked_service": self.service.id,
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_landing = Page.objects.get(pk=res.json()["id"])
        self.assertIsNotNone(new_landing.translation_group)

    def test_service_landing_explicit_translation_group_not_overridden(self):
        """If the client explicitly passes translation_group, we don't override."""
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        service_en = Service.objects.create(
            workspace=self.workspace, name="Haircut", slug="haircut",
            duration_minutes=30, status="active", locale="en",
            translation_group=self.service.translation_group,
        )
        Page.objects.create(
            workspace=self.workspace, title="Corte Landing", slug="corte-landing",
            type="service", linked_service=self.service, locale="es",
        )
        custom_tg = "00000000-0000-0000-0000-000000000abc"
        res = self.client.post(
            "/api/pages/",
            data={
                "title": "Haircut Landing",
                "type": "service",
                "locale": "en",
                "linked_service": service_en.id,
                "translation_group": custom_tg,
            },
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_landing = Page.objects.get(pk=res.json()["id"])
        self.assertEqual(str(new_landing.translation_group), custom_tg)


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
