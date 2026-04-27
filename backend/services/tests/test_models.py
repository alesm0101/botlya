from decimal import Decimal

from django.test import TestCase

from services.models import (
    Service, ServiceCategory, ServiceCategoryTranslation, ServiceTranslation,
)
from tenants.models import Tenant


class ServiceCategoryModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_category_with_translation(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace)
        ServiceCategoryTranslation.objects.create(
            category=cat, workspace=self.workspace, locale="es",
            name="Pelo", slug="pelo",
        )
        self.assertEqual(str(cat), "Pelo")

    def test_slug_unique_per_workspace_locale(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace)
        ServiceCategoryTranslation.objects.create(
            category=cat, workspace=self.workspace, locale="es",
            name="Pelo", slug="pelo",
        )
        cat2 = ServiceCategory.objects.create(workspace=self.workspace)
        from django.db import IntegrityError
        with self.assertRaises(IntegrityError):
            ServiceCategoryTranslation.objects.create(
                category=cat2, workspace=self.workspace, locale="es",
                name="Pelo otro", slug="pelo",
            )


class ServiceModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def _create(self, name="Corte", **extra):
        svc = Service.objects.create(workspace=self.workspace, **extra)
        ServiceTranslation.objects.create(
            service=svc, workspace=self.workspace, locale="es",
            name=name, slug=name.lower().replace(" ", "-"),
        )
        return svc

    def test_create_service_with_translation(self):
        svc = self._create("Corte", duration_minutes=30)
        self.assertEqual(svc.duration_minutes, 30)
        self.assertEqual(svc.status, "draft")
        self.assertTrue(svc.auto_confirm)
        self.assertIsNone(svc.price)

    def test_str_pulls_from_translation(self):
        svc = self._create("Consulta", duration_minutes=45)
        self.assertEqual(str(svc), "Consulta")

    def test_service_with_price_and_category(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace)
        svc = self._create("Corte Premium", duration_minutes=45,
                           price=Decimal("35.00"), category=cat)
        self.assertEqual(svc.price, Decimal("35.00"))
        self.assertEqual(svc.category, cat)

    def test_category_deletion_sets_null(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace)
        svc = self._create("Corte", duration_minutes=30, category=cat)
        cat.delete()
        svc.refresh_from_db()
        self.assertIsNone(svc.category)
