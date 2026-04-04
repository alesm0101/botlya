from decimal import Decimal

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from products.models import Category, Product, ProductImage
from tenants.models import Tenant


class ProductsAPITestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a = self.tenant_a.tenants_workspace_set.first()
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()
        self.admin = User.objects.create_user(
            username="admin", password="test",
            tenant=self.tenant_a, workspace=self.workspace_a, role="admin",
        )
        self.editor = User.objects.create_user(
            username="editor", password="test",
            tenant=self.tenant_a, workspace=self.workspace_a, role="editor",
        )
        self.viewer = User.objects.create_user(
            username="viewer", password="test",
            tenant=self.tenant_a, workspace=self.workspace_a, role="viewer",
        )
        self.user_b = User.objects.create_user(
            username="user_b", password="test",
            tenant=self.tenant_b, workspace=self.workspace_b, role="admin",
        )

    def login(self, user):
        self.client.logout()
        self.client.login(username=user.username, password="test")


class CategoryAPITest(ProductsAPITestBase):
    def setUp(self):
        super().setUp()
        self.category = Category.objects.create(workspace=self.workspace_a, name="Electronics")
        Category.objects.create(workspace=self.workspace_b, name="Books")

    def test_list_categories_filtered_by_tenant(self):
        self.login(self.admin)
        response = self.client.get("/api/products/categories/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["name"], "Electronics")

    def test_create_category(self):
        self.login(self.editor)
        response = self.client.post("/api/products/categories/", {"name": "Clothing"})
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Category.objects.filter(workspace=self.workspace_a).count(), 2)

    def test_viewer_cannot_create(self):
        self.login(self.viewer)
        response = self.client.post("/api/products/categories/", {"name": "Fail"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_viewer_can_read(self):
        self.login(self.viewer)
        response = self.client.get("/api/products/categories/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_editor_cannot_delete(self):
        self.login(self.editor)
        response = self.client.delete(f"/api/products/categories/{self.category.id}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_admin_can_delete(self):
        self.login(self.admin)
        response = self.client.delete(f"/api/products/categories/{self.category.id}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)

    def test_tenant_isolation(self):
        self.login(self.user_b)
        response = self.client.get("/api/products/categories/")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["name"], "Books")

    def test_unauthenticated_denied(self):
        response = self.client.get("/api/products/categories/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class ProductAPITest(ProductsAPITestBase):
    def setUp(self):
        super().setUp()
        self.category = Category.objects.create(workspace=self.workspace_a, name="Electronics")
        self.product = Product.objects.create(
            workspace=self.workspace_a, category=self.category,
            name="Laptop", price=Decimal("999.99"), stock=10,
        )
        Product.objects.create(
            workspace=self.workspace_b, name="Other Product", price=Decimal("50.00"),
        )

    def test_list_products_filtered_by_tenant(self):
        self.login(self.admin)
        response = self.client.get("/api/products/")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["name"], "Laptop")

    def test_create_product(self):
        self.login(self.editor)
        response = self.client.post("/api/products/", {
            "name": "Phone", "price": "599.99", "stock": 5,
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        product = Product.objects.get(name="Phone")
        self.assertEqual(product.workspace, self.workspace_a)

    def test_product_includes_nested_images(self):
        ProductImage.objects.create(
            product=self.product, image="products/images/test.jpg", order=0,
        )
        self.login(self.viewer)
        response = self.client.get(f"/api/products/{self.product.id}/")
        self.assertEqual(len(response.data["images"]), 1)

    def test_update_product(self):
        self.login(self.editor)
        response = self.client.patch(
            f"/api/products/{self.product.id}/", {"price": "899.99"}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.product.refresh_from_db()
        self.assertEqual(self.product.price, Decimal("899.99"))


class ProductImageAPITest(ProductsAPITestBase):
    def setUp(self):
        super().setUp()
        self.product = Product.objects.create(
            workspace=self.workspace_a, name="Laptop", price=Decimal("999.99"),
        )
        self.image = ProductImage.objects.create(
            product=self.product, image="products/images/test.jpg", order=0,
        )

    def test_list_images_for_product(self):
        self.login(self.viewer)
        response = self.client.get(f"/api/products/{self.product.id}/images/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)

    def test_tenant_isolation_on_nested(self):
        product_b = Product.objects.create(
            workspace=self.workspace_b, name="Other", price=Decimal("10.00"),
        )
        ProductImage.objects.create(
            product=product_b, image="products/images/other.jpg",
        )
        self.login(self.viewer)
        response = self.client.get(f"/api/products/{product_b.id}/images/")
        self.assertEqual(len(response.data), 0)
