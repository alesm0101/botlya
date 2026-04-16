from decimal import Decimal

from django.test import TestCase

from products.models import Category, Product, ProductImage
from tenants.models import Tenant


class CategoryModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_category(self):
        category = Category.objects.create(workspace=self.workspace, name="Electronics")
        self.assertEqual(category.name, "Electronics")
        self.assertEqual(category.slug, "electronics")
        self.assertEqual(category.workspace, self.workspace)

    def test_slug_auto_generated(self):
        category = Category.objects.create(workspace=self.workspace, name="Home & Garden")
        self.assertEqual(category.slug, "home-garden")

    def test_slug_not_overwritten(self):
        category = Category.objects.create(
            workspace=self.workspace, name="Electronics", slug="custom-slug"
        )
        self.assertEqual(category.slug, "custom-slug")

    def test_str_representation(self):
        category = Category.objects.create(workspace=self.workspace, name="Electronics")
        self.assertEqual(str(category), "Electronics")

    def test_ordering(self):
        Category.objects.create(workspace=self.workspace, name="Zebra")
        Category.objects.create(workspace=self.workspace, name="Alpha")
        categories = list(
            Category.objects.filter(workspace=self.workspace).values_list("name", flat=True)
        )
        self.assertEqual(categories, ["Alpha", "Zebra"])

    def test_unique_slug_per_workspace(self):
        Category.objects.create(workspace=self.workspace, name="Food", slug="food")
        tenant2 = Tenant.objects.create(name="Other Corp")
        workspace2 = tenant2.tenants_workspace_set.first()
        category2 = Category.objects.create(workspace=workspace2, name="Food", slug="food")
        self.assertEqual(category2.slug, "food")


class ProductModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.category = Category.objects.create(workspace=self.workspace, name="Electronics")

    def test_create_product(self):
        product = Product.objects.create(
            workspace=self.workspace,
            category=self.category,
            name="Laptop",
            price=Decimal("999.99"),
            stock=10,
        )
        self.assertEqual(product.name, "Laptop")
        self.assertEqual(product.slug, "laptop")
        self.assertEqual(product.price, Decimal("999.99"))
        self.assertEqual(product.stock, 10)
        self.assertEqual(product.status, "draft")

    def test_product_without_category(self):
        product = Product.objects.create(
            workspace=self.workspace,
            name="Misc Item",
            price=Decimal("5.00"),
        )
        self.assertIsNone(product.category)

    def test_category_deletion_sets_null(self):
        product = Product.objects.create(
            workspace=self.workspace,
            category=self.category,
            name="Phone",
            price=Decimal("599.99"),
        )
        self.category.delete()
        product.refresh_from_db()
        self.assertIsNone(product.category)

    def test_str_representation(self):
        product = Product.objects.create(
            workspace=self.workspace, name="Keyboard", price=Decimal("49.99")
        )
        self.assertEqual(str(product), "Keyboard")

    def test_default_stock_is_zero(self):
        product = Product.objects.create(
            workspace=self.workspace, name="New Item", price=Decimal("10.00")
        )
        self.assertEqual(product.stock, 0)

    def test_default_status_is_draft(self):
        product = Product.objects.create(
            workspace=self.workspace, name="Active Item", price=Decimal("10.00")
        )
        self.assertEqual(product.status, "draft")

    def test_category_products_related_name(self):
        Product.objects.create(
            workspace=self.workspace, category=self.category, name="P1", price=Decimal("10.00")
        )
        Product.objects.create(
            workspace=self.workspace, category=self.category, name="P2", price=Decimal("20.00")
        )
        self.assertEqual(self.category.products.count(), 2)


class ProductImageModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.product = Product.objects.create(
            workspace=self.workspace, name="Laptop", price=Decimal("999.99")
        )

    def test_str_representation(self):
        image = ProductImage.objects.create(
            product=self.product, image="products/images/test.jpg", order=0
        )
        self.assertEqual(str(image), "Laptop - Image 0")

    def test_default_is_cover_false(self):
        image = ProductImage.objects.create(
            product=self.product, image="products/images/test.jpg"
        )
        self.assertFalse(image.is_cover)

    def test_ordering_by_order(self):
        ProductImage.objects.create(
            product=self.product, image="products/images/b.jpg", order=2
        )
        ProductImage.objects.create(
            product=self.product, image="products/images/a.jpg", order=1
        )
        images = list(self.product.images.values_list("order", flat=True))
        self.assertEqual(images, [1, 2])

    def test_product_deletion_cascades(self):
        ProductImage.objects.create(
            product=self.product, image="products/images/test.jpg"
        )
        self.product.delete()
        self.assertEqual(ProductImage.objects.count(), 0)

    def test_multiple_images_per_product(self):
        ProductImage.objects.create(
            product=self.product, image="products/images/1.jpg", order=0, is_cover=True
        )
        ProductImage.objects.create(
            product=self.product, image="products/images/2.jpg", order=1
        )
        ProductImage.objects.create(
            product=self.product, image="products/images/3.jpg", order=2
        )
        self.assertEqual(self.product.images.count(), 3)
