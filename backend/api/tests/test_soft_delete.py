"""Soft-delete + restore + trash + permanent + purge tests.

Covers Pages, Services, their translations, and the management command.
"""
from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from bookings.models import Appointment
from core.tests.factories import create_user_with_membership
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from services.models import Service, ServiceTranslation
from tenants.models import Tenant


class LifecycleTestBase(TestCase):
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

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class PageSoftDeleteTest(LifecycleTestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        self.tr_es = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        self.tr_en = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="en",
            title="Hello", slug="hello",
        )
        self.block = PageBlock.objects.create(
            page=self.page, block_type="text", order=0,
        )
        self.block_tr = PageBlockTranslation.objects.create(
            block=self.block, locale="es", content={"body": "hola"},
        )

    def test_soft_delete_cascades_to_translations_and_blocks(self):
        self.page.soft_delete()
        self.page.refresh_from_db()
        self.tr_es.refresh_from_db()
        self.tr_en.refresh_from_db()
        self.block.refresh_from_db()
        self.block_tr.refresh_from_db()
        self.assertIsNotNone(self.page.deleted_at)
        self.assertIsNotNone(self.tr_es.deleted_at)
        self.assertIsNotNone(self.tr_en.deleted_at)
        self.assertIsNotNone(self.block.deleted_at)
        self.assertIsNotNone(self.block_tr.deleted_at)

    def test_default_manager_excludes_soft_deleted(self):
        self.page.soft_delete()
        self.assertFalse(Page.objects.filter(pk=self.page.pk).exists())
        self.assertTrue(Page.all_objects.filter(pk=self.page.pk).exists())
        self.assertFalse(PageTranslation.objects.filter(pk=self.tr_es.pk).exists())
        self.assertFalse(PageBlock.objects.filter(pk=self.block.pk).exists())

    def test_restore_reverses_cascade(self):
        self.page.soft_delete()
        self.page.refresh_from_db()
        self.page.restore()
        self.page.refresh_from_db()
        self.tr_es.refresh_from_db()
        self.block.refresh_from_db()
        self.block_tr.refresh_from_db()
        self.assertIsNone(self.page.deleted_at)
        self.assertIsNone(self.tr_es.deleted_at)
        self.assertIsNone(self.block.deleted_at)
        self.assertIsNone(self.block_tr.deleted_at)


class PageTrashEndpointTest(LifecycleTestBase):
    def test_trash_lists_only_deleted_pages_for_workspace(self):
        live = Page.objects.create(workspace=self.workspace)
        deleted = Page.objects.create(workspace=self.workspace)
        deleted.soft_delete()
        self.login(self.admin)
        res = self.client.get("/api/pages/trash/")
        self.assertEqual(res.status_code, 200)
        ids = [p["id"] for p in res.data]
        self.assertIn(str(deleted.pk), ids)
        self.assertNotIn(str(live.pk), ids)

    def test_restore_endpoint(self):
        page = Page.objects.create(workspace=self.workspace)
        page.soft_delete()
        self.login(self.admin)
        res = self.client.post(f"/api/pages/{page.pk}/restore/")
        self.assertEqual(res.status_code, 200)
        page.refresh_from_db()
        self.assertIsNone(page.deleted_at)

    def test_restore_requires_admin(self):
        """Regression: TenantPermissionMixin.get_permissions eclipses
        @action(permission_classes=[IsTenantAdmin]) — viewer and editor
        roles both fell through to IsTenantViewer. The restore action now
        re-checks IsTenantAdmin explicitly."""
        page = Page.objects.create(workspace=self.workspace)
        page.soft_delete()
        viewer = create_user_with_membership(
            workspace=self.workspace, role="viewer",
            username="viewer", password="test", tenant=self.tenant,
        )
        for user in (viewer, self.editor):
            self.login(user)
            res = self.client.post(f"/api/pages/{page.pk}/restore/")
            self.assertEqual(res.status_code, 403, f"{user.username} should be 403")


class PagePermanentDeleteTest(LifecycleTestBase):
    def test_permanent_delete_succeeds_when_no_blockers(self):
        page = Page.objects.create(workspace=self.workspace)
        page.soft_delete()
        self.login(self.admin)
        res = self.client.delete(f"/api/pages/{page.pk}/permanent/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Page.all_objects.filter(pk=page.pk).exists())

    def test_permanent_delete_blocked_by_live_children(self):
        parent = Page.objects.create(workspace=self.workspace)
        Page.objects.create(workspace=self.workspace, parent=parent)
        parent.soft_delete()
        self.login(self.admin)
        res = self.client.delete(f"/api/pages/{parent.pk}/permanent/")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.data["error"], "has_associations")
        self.assertIn("children", res.data["details"])

    def test_permanent_delete_requires_admin(self):
        page = Page.objects.create(workspace=self.workspace)
        page.soft_delete()
        self.login(self.editor)
        res = self.client.delete(f"/api/pages/{page.pk}/permanent/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class ServiceSoftDeleteTest(LifecycleTestBase):
    def test_service_soft_delete_cascades_to_translations(self):
        service = Service.objects.create(workspace=self.workspace)
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es",
            name="Servicio", slug="servicio",
        )
        service.soft_delete()
        service.refresh_from_db()
        self.assertIsNotNone(service.deleted_at)
        self.assertEqual(
            ServiceTranslation.objects.filter(service=service).count(), 0,
        )
        self.assertEqual(
            ServiceTranslation.all_objects.filter(service=service).count(), 1,
        )

    def test_service_destroy_action_uses_soft_delete(self):
        service = Service.objects.create(workspace=self.workspace)
        self.login(self.admin)
        res = self.client.delete(f"/api/services/{service.pk}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertTrue(Service.all_objects.filter(pk=service.pk).exists())
        service.refresh_from_db()
        self.assertIsNotNone(service.deleted_at)

    def test_service_restore_endpoint(self):
        service = Service.objects.create(workspace=self.workspace)
        service.soft_delete()
        self.login(self.admin)
        res = self.client.post(f"/api/services/{service.pk}/restore/")
        self.assertEqual(res.status_code, 200)
        service.refresh_from_db()
        self.assertIsNone(service.deleted_at)


class ServicePermanentDeleteTest(LifecycleTestBase):
    def test_permanent_delete_blocked_by_future_appointment(self):
        service = Service.objects.create(workspace=self.workspace)
        Appointment.objects.create(
            workspace=self.workspace, service=service,
            customer_name="Test", starts_at=timezone.now() + timedelta(days=1),
            ends_at=timezone.now() + timedelta(days=1, hours=1),
            status="confirmed",
        )
        service.soft_delete()
        self.login(self.admin)
        res = self.client.delete(f"/api/services/{service.pk}/permanent/")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.data["error"], "has_associations")
        self.assertEqual(res.data["details"]["future_appointments"], 1)

    def test_permanent_delete_succeeds_with_only_past_appointments(self):
        service = Service.objects.create(workspace=self.workspace)
        Appointment.objects.create(
            workspace=self.workspace, service=service,
            customer_name="Past", starts_at=timezone.now() - timedelta(days=2),
            ends_at=timezone.now() - timedelta(days=2, hours=-1),
            status="confirmed",
        )
        service.soft_delete()
        self.login(self.admin)
        res = self.client.delete(f"/api/services/{service.pk}/permanent/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)


class TranslationSoftDeleteTest(LifecycleTestBase):
    def test_translation_destroy_uses_soft_delete(self):
        page = Page.objects.create(workspace=self.workspace)
        # Default-locale translation cannot be deleted by NestedTranslationViewSet.
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        en = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            title="Hello", slug="hello",
        )
        self.login(self.admin)
        res = self.client.delete(f"/api/pages/{page.pk}/translations/en/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertTrue(PageTranslation.all_objects.filter(pk=en.pk).exists())
        en.refresh_from_db()
        self.assertIsNotNone(en.deleted_at)

    def test_translation_restore_endpoint(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        en = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            title="Hello", slug="hello",
        )
        en.soft_delete()
        self.login(self.admin)
        res = self.client.post(f"/api/pages/{page.pk}/translations/en/restore/")
        self.assertEqual(res.status_code, 200)
        en.refresh_from_db()
        self.assertIsNone(en.deleted_at)

    def test_default_locale_translation_cannot_be_deleted(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        self.login(self.admin)
        res = self.client.delete(f"/api/pages/{page.pk}/translations/es/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)


class PurgeCommandTest(LifecycleTestBase):
    def _set_deleted_at(self, instance, days_ago):
        when = timezone.now() - timedelta(days=days_ago)
        type(instance).all_objects.filter(pk=instance.pk).update(deleted_at=when)

    def test_dry_run_does_not_delete(self):
        page = Page.objects.create(workspace=self.workspace)
        page.soft_delete()
        self._set_deleted_at(page, 60)
        out = StringIO()
        call_command("purge_deleted", "--dry-run", stdout=out)
        self.assertIn("would purge", out.getvalue())
        self.assertTrue(Page.all_objects.filter(pk=page.pk).exists())

    def test_real_run_purges_old_rows(self):
        recent = Page.objects.create(workspace=self.workspace)
        old = Page.objects.create(workspace=self.workspace)
        recent.soft_delete()
        old.soft_delete()
        self._set_deleted_at(old, 60)
        self._set_deleted_at(recent, 5)
        call_command("purge_deleted", stdout=StringIO())
        self.assertFalse(Page.all_objects.filter(pk=old.pk).exists())
        self.assertTrue(Page.all_objects.filter(pk=recent.pk).exists())

    def test_per_model_override(self):
        page = Page.objects.create(workspace=self.workspace)
        page.soft_delete()
        self._set_deleted_at(page, 10)
        # Default 30 days won't touch a 10-day-old row, but --page-days=5 will.
        call_command("purge_deleted", "--page-days=5", stdout=StringIO())
        self.assertFalse(Page.all_objects.filter(pk=page.pk).exists())

    def test_idempotent(self):
        page = Page.objects.create(workspace=self.workspace)
        page.soft_delete()
        self._set_deleted_at(page, 60)
        call_command("purge_deleted", stdout=StringIO())
        # Running again is a no-op.
        out = StringIO()
        call_command("purge_deleted", stdout=out)
        self.assertNotIn("would purge", out.getvalue())
