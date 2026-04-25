from decimal import Decimal

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from core.tests.factories import create_user_with_membership
from products.models import Category, CategoryTranslation, Product, ProductTranslation
from tenants.models import Tenant


class ProductsAPITestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Tenant A")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.save()
        self.admin = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="test", tenant=self.tenant,
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class ProductCRUDTest(ProductsAPITestBase):
    def test_create_product_and_add_translation(self):
        self.login(self.admin)
        res = self.client.post(
            "/api/products/",
            {"price": "9.99", "stock": 5, "status": "draft"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        product_id = res.data["id"]
        tr_res = self.client.post(
            f"/api/products/{product_id}/translations/",
            {"locale": "es", "slug": "laptop", "name": "Laptop"},
            format="json",
        )
        self.assertEqual(tr_res.status_code, 201, tr_res.content)

    def test_retrieve_includes_translations(self):
        p = Product.objects.create(workspace=self.workspace, price=Decimal("5"))
        ProductTranslation.objects.create(
            product=p, workspace=self.workspace, locale="es",
            slug="foo", name="Foo",
        )
        self.login(self.admin)
        res = self.client.get(f"/api/products/{p.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["translations"]), 1)


class CategoryTranslationTest(ProductsAPITestBase):
    def test_create_and_list_translations(self):
        cat = Category.objects.create(workspace=self.workspace)
        self.login(self.admin)
        res = self.client.post(
            f"/api/products/categories/{cat.id}/translations/",
            {"locale": "es", "slug": "electronica", "name": "Electrónica"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        listing = self.client.get(f"/api/products/categories/{cat.id}/translations/")
        self.assertEqual(len(listing.data), 1)
