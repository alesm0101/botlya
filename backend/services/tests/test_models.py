from decimal import Decimal

from django.test import TestCase

from services.models import Service, ServiceBlock, ServiceCategory
from tenants.models import Tenant


class ServiceCategoryModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_category(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace, name="Hair")
        self.assertEqual(cat.name, "Hair")
        self.assertEqual(cat.slug, "hair")

    def test_slug_auto_generated(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace, name="Skin Care")
        self.assertEqual(cat.slug, "skin-care")

    def test_str_representation(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace, name="Nails")
        self.assertEqual(str(cat), "Nails")

    def test_unique_slug_per_workspace(self):
        ServiceCategory.objects.create(workspace=self.workspace, name="Hair")
        tenant2 = Tenant.objects.create(name="Other Corp")
        workspace2 = tenant2.tenants_workspace_set.first()
        cat2 = ServiceCategory.objects.create(workspace=workspace2, name="Hair")
        self.assertEqual(cat2.slug, "hair")


class ServiceModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_service(self):
        service = Service.objects.create(
            workspace=self.workspace, name="Haircut", duration_minutes=30
        )
        self.assertEqual(service.name, "Haircut")
        self.assertEqual(service.slug, "haircut")
        self.assertEqual(service.duration_minutes, 30)
        self.assertEqual(service.buffer_minutes, 0)
        self.assertEqual(service.capacity, 1)
        self.assertEqual(service.status, "draft")
        self.assertTrue(service.auto_confirm)
        self.assertIsNone(service.price)
        self.assertIsNone(service.category)

    def test_service_with_price_and_category(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace, name="Hair")
        service = Service.objects.create(
            workspace=self.workspace,
            name="Premium Cut",
            duration_minutes=45,
            price=Decimal("35.00"),
            category=cat,
        )
        self.assertEqual(service.price, Decimal("35.00"))
        self.assertEqual(service.category, cat)

    def test_service_seo_fields(self):
        service = Service.objects.create(
            workspace=self.workspace,
            name="Facial",
            duration_minutes=60,
            meta_title="Best Facial Treatment",
            meta_description="Relax with our premium facial.",
        )
        self.assertEqual(service.meta_title, "Best Facial Treatment")
        self.assertEqual(service.meta_description, "Relax with our premium facial.")

    def test_slug_auto_generated(self):
        service = Service.objects.create(
            workspace=self.workspace, name="Deep Tissue Massage", duration_minutes=60
        )
        self.assertEqual(service.slug, "deep-tissue-massage")

    def test_str_representation(self):
        service = Service.objects.create(
            workspace=self.workspace, name="Consultation", duration_minutes=45
        )
        self.assertEqual(str(service), "Consultation")

    def test_unique_slug_per_workspace(self):
        Service.objects.create(
            workspace=self.workspace, name="Haircut", duration_minutes=30
        )
        tenant2 = Tenant.objects.create(name="Other Corp")
        workspace2 = tenant2.tenants_workspace_set.first()
        service2 = Service.objects.create(
            workspace=workspace2, name="Haircut", duration_minutes=30
        )
        self.assertEqual(service2.slug, "haircut")

    def test_category_deletion_sets_null(self):
        cat = ServiceCategory.objects.create(workspace=self.workspace, name="Hair")
        service = Service.objects.create(
            workspace=self.workspace, name="Haircut", duration_minutes=30, category=cat
        )
        cat.delete()
        service.refresh_from_db()
        self.assertIsNone(service.category)


class ServiceBlockModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.service = Service.objects.create(
            workspace=self.workspace, name="Haircut", duration_minutes=30
        )

    def test_create_block(self):
        block = ServiceBlock.objects.create(
            service=self.service, block_type="hero", content={"title": "Welcome"}, order=0
        )
        self.assertEqual(block.block_type, "hero")
        self.assertEqual(block.content, {"title": "Welcome"})
        self.assertEqual(block.order, 0)

    def test_str_representation(self):
        block = ServiceBlock.objects.create(
            service=self.service, block_type="text", order=1
        )
        self.assertEqual(str(block), "Haircut - Text (1)")

    def test_blocks_ordered_by_order(self):
        ServiceBlock.objects.create(service=self.service, block_type="text", order=2)
        ServiceBlock.objects.create(service=self.service, block_type="hero", order=0)
        ServiceBlock.objects.create(service=self.service, block_type="gallery", order=1)
        blocks = list(self.service.blocks.values_list("block_type", flat=True))
        self.assertEqual(blocks, ["hero", "gallery", "text"])

    def test_cascade_delete(self):
        ServiceBlock.objects.create(service=self.service, block_type="hero", order=0)
        ServiceBlock.objects.create(service=self.service, block_type="text", order=1)
        self.assertEqual(ServiceBlock.objects.count(), 2)
        self.service.delete()
        self.assertEqual(ServiceBlock.objects.count(), 0)

    def test_all_block_types_valid(self):
        valid_types = ["hero", "text", "gallery", "highlights", "booking_cta", "faq", "testimonials"]
        for idx, bt in enumerate(valid_types):
            block = ServiceBlock.objects.create(
                service=self.service, block_type=bt, order=idx
            )
            self.assertEqual(block.block_type, bt)
