from decimal import Decimal

from django.test import TestCase

from products.models import (
    Category, CategoryTranslation, Product, ProductImage, ProductTranslation,
)
from tenants.models import Tenant


class CategoryModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_category_with_translation(self):
        cat = Category.objects.create(workspace=self.workspace)
        CategoryTranslation.objects.create(
            category=cat, workspace=self.workspace, locale="es",
            name="Electrónica", slug="electronica",
        )
        self.assertEqual(str(cat), "Electrónica")


class ProductModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.category = Category.objects.create(workspace=self.workspace)

    def _create(self, name="Laptop", **extra):
        product = Product.objects.create(workspace=self.workspace, **extra)
        ProductTranslation.objects.create(
            product=product, workspace=self.workspace, locale="es",
            name=name, slug=name.lower().replace(" ", "-"),
        )
        return product

    def test_create_product(self):
        product = self._create("Laptop", category=self.category, price=Decimal("999.99"), stock=10)
        self.assertEqual(product.price, Decimal("999.99"))
        self.assertEqual(product.stock, 10)
        self.assertEqual(product.status, "draft")

    def test_str_pulls_from_translation(self):
        product = self._create("Teclado", price=Decimal("49.99"))
        self.assertEqual(str(product), "Teclado")

    def test_default_stock_zero(self):
        product = self._create("Nuevo", price=Decimal("10.00"))
        self.assertEqual(product.stock, 0)

    def test_category_deletion_sets_null(self):
        product = self._create("Phone", category=self.category, price=Decimal("599.99"))
        self.category.delete()
        product.refresh_from_db()
        self.assertIsNone(product.category)


class ProductImageModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.product = Product.objects.create(workspace=self.workspace, price=Decimal("10"))

    def test_ordering_by_order(self):
        ProductImage.objects.create(product=self.product, image="a.jpg", order=2)
        ProductImage.objects.create(product=self.product, image="b.jpg", order=1)
        orders = list(self.product.images.values_list("order", flat=True))
        self.assertEqual(orders, [1, 2])

    def test_product_deletion_cascades(self):
        ProductImage.objects.create(product=self.product, image="a.jpg")
        self.product.delete()
        self.assertEqual(ProductImage.objects.count(), 0)
