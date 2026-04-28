from django.test import TestCase
from rest_framework.test import APIClient

from core.tests.factories import create_user_with_membership
from core.translation_signals import disable_stale_signal
from pages.models import Page, PageTranslation
from services.models import Service, ServiceTranslation
from tenants.models import Tenant


class StaleSignalTestBase(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en", "fr"]
        self.workspace.save()


class PageStaleSignalTests(StaleSignalTestBase):
    def _make_page_with_translations(self, en_status="published", fr_status="published"):
        page = Page.objects.create(workspace=self.workspace, status="active")
        es = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio", description="Texto en español",
            translation_status="published",
        )
        en = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            slug="home", title="Home", description="Text in English",
            translation_status=en_status,
        )
        fr = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="fr",
            slug="accueil", title="Accueil", description="Texte en français",
            translation_status=fr_status,
        )
        return page, es, en, fr

    def test_source_text_edit_marks_published_siblings_stale(self):
        page, es, en, fr = self._make_page_with_translations()
        es.title = "Inicio actualizado"
        es.save()
        en.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(en.translation_status, "stale")
        self.assertEqual(fr.translation_status, "stale")

    def test_source_description_edit_marks_siblings_stale(self):
        page, es, en, fr = self._make_page_with_translations()
        es.description = "Nuevo texto"
        es.save()
        en.refresh_from_db()
        self.assertEqual(en.translation_status, "stale")

    def test_non_source_edit_has_no_effect(self):
        page, es, en, fr = self._make_page_with_translations()
        en.title = "Updated home"
        en.save()
        es.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(es.translation_status, "published")
        self.assertEqual(fr.translation_status, "published")

    def test_translation_status_only_change_is_inert(self):
        page, es, en, fr = self._make_page_with_translations()
        es.translation_status = "draft"
        es.save()
        en.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(en.translation_status, "published")
        self.assertEqual(fr.translation_status, "published")

    def test_draft_siblings_are_not_promoted(self):
        page, es, en, fr = self._make_page_with_translations(en_status="draft")
        es.title = "Cambiado"
        es.save()
        en.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(en.translation_status, "draft")
        self.assertEqual(fr.translation_status, "stale")

    def test_already_stale_siblings_are_left_alone(self):
        page, es, en, fr = self._make_page_with_translations(en_status="stale")
        es.title = "Cambiado"
        es.save()
        en.refresh_from_db()
        self.assertEqual(en.translation_status, "stale")

    def test_create_does_not_propagate(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            slug="home", title="Home", translation_status="published",
        )
        new_es = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio", translation_status="published",
        )
        en = PageTranslation.objects.get(page=page, locale="en")
        self.assertEqual(en.translation_status, "published")
        self.assertIsNotNone(new_es.pk)

    def test_save_with_no_text_change_is_inert(self):
        page, es, en, fr = self._make_page_with_translations()
        es.save()
        en.refresh_from_db()
        self.assertEqual(en.translation_status, "published")

    def test_disable_stale_signal_context_manager(self):
        page, es, en, fr = self._make_page_with_translations()
        with disable_stale_signal():
            es.title = "Inicio actualizado"
            es.save()
        en.refresh_from_db()
        self.assertEqual(en.translation_status, "published")


class ServiceStaleSignalTests(StaleSignalTestBase):
    def _make_service_with_translations(self, en_status="published", fr_status="published"):
        service = Service.objects.create(
            workspace=self.workspace, duration_minutes=30, status="active",
        )
        es = ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es",
            slug="corte", name="Corte", description="Servicio en español",
            translation_status="published",
        )
        en = ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="en",
            slug="haircut", name="Haircut", description="Service in English",
            translation_status=en_status,
        )
        fr = ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="fr",
            slug="coupe", name="Coupe", description="Service en français",
            translation_status=fr_status,
        )
        return service, es, en, fr

    def test_source_text_edit_marks_published_siblings_stale(self):
        service, es, en, fr = self._make_service_with_translations()
        es.name = "Corte actualizado"
        es.save()
        en.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(en.translation_status, "stale")
        self.assertEqual(fr.translation_status, "stale")

    def test_source_description_edit_marks_siblings_stale(self):
        service, es, en, fr = self._make_service_with_translations()
        es.description = "Otra descripción"
        es.save()
        en.refresh_from_db()
        self.assertEqual(en.translation_status, "stale")

    def test_non_source_edit_has_no_effect(self):
        service, es, en, fr = self._make_service_with_translations()
        en.name = "New haircut"
        en.save()
        es.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(es.translation_status, "published")
        self.assertEqual(fr.translation_status, "published")

    def test_translation_status_only_change_is_inert(self):
        service, es, en, fr = self._make_service_with_translations()
        es.translation_status = "draft"
        es.save()
        en.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(en.translation_status, "published")
        self.assertEqual(fr.translation_status, "published")

    def test_draft_siblings_are_not_promoted(self):
        service, es, en, fr = self._make_service_with_translations(en_status="draft")
        es.name = "Cambiado"
        es.save()
        en.refresh_from_db()
        fr.refresh_from_db()
        self.assertEqual(en.translation_status, "draft")
        self.assertEqual(fr.translation_status, "stale")

    def test_already_stale_siblings_are_left_alone(self):
        service, es, en, fr = self._make_service_with_translations(en_status="stale")
        es.name = "Cambiado"
        es.save()
        en.refresh_from_db()
        self.assertEqual(en.translation_status, "stale")

    def test_create_does_not_propagate(self):
        service = Service.objects.create(
            workspace=self.workspace, duration_minutes=30, status="active",
        )
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="en",
            slug="haircut", name="Haircut", translation_status="published",
        )
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es",
            slug="corte", name="Corte", translation_status="published",
        )
        en = ServiceTranslation.objects.get(service=service, locale="en")
        self.assertEqual(en.translation_status, "published")

    def test_disable_stale_signal_context_manager(self):
        service, es, en, fr = self._make_service_with_translations()
        with disable_stale_signal():
            es.name = "Corte actualizado"
            es.save()
        en.refresh_from_db()
        self.assertEqual(en.translation_status, "published")


class TranslateEndpointStaleTests(StaleSignalTestBase):
    """The auto-translate endpoint must not mark anything stale."""

    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.admin = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="x", tenant=self.tenant,
        )
        self.client.force_login(self.admin)

    def test_service_translate_endpoint_does_not_propagate(self):
        service = Service.objects.create(
            workspace=self.workspace, duration_minutes=30, status="active",
        )
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es",
            slug="corte", name="Corte", translation_status="published",
        )
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="en",
            slug="haircut", name="Haircut", translation_status="published",
        )
        res = self.client.post(
            f"/api/services/{service.id}/translate/",
            {"locale": "fr", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        en = ServiceTranslation.objects.get(service=service, locale="en")
        self.assertEqual(en.translation_status, "published")

    def test_page_translate_endpoint_does_not_propagate(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio", translation_status="published",
        )
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            slug="home", title="Home", translation_status="published",
        )
        res = self.client.post(
            f"/api/pages/{page.id}/translate/",
            {"locale": "fr", "skip_translation": True},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        en = PageTranslation.objects.get(page=page, locale="en")
        self.assertEqual(en.translation_status, "published")
