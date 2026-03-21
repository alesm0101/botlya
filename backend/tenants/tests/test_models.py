from django.test import TestCase

from tenants.models import Tenant


class TenantModelTest(TestCase):
    def test_create_tenant(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        self.assertEqual(tenant.name, "Acme Corp")
        self.assertEqual(tenant.slug, "acme-corp")
        self.assertEqual(tenant.plan, "starter")
        self.assertTrue(tenant.active)

    def test_slug_auto_generated(self):
        tenant = Tenant.objects.create(name="My Test Company")
        self.assertEqual(tenant.slug, "my-test-company")

    def test_slug_not_overwritten(self):
        tenant = Tenant.objects.create(name="Acme Corp", slug="custom-slug")
        self.assertEqual(tenant.slug, "custom-slug")

    def test_str_representation(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        self.assertEqual(str(tenant), "Acme Corp")

    def test_ordering(self):
        Tenant.objects.create(name="Zebra Inc")
        Tenant.objects.create(name="Alpha LLC")
        tenants = list(Tenant.objects.values_list("name", flat=True))
        self.assertEqual(tenants, ["Alpha LLC", "Zebra Inc"])
