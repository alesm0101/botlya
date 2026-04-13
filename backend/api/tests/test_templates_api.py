from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from pages.models import PageTemplate, PageTemplateBlock
from pages.template_resolver import resolve_template
from products.models import Category, Product, ProductImage
from tenants.models import Tenant


class TemplatesAPITestBase(TestCase):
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
        self.client.force_login(user)


class PageTemplateAPITest(TemplatesAPITestBase):
    def setUp(self):
        super().setUp()
        self.template = PageTemplate.objects.create(
            workspace=self.workspace_a, name="Product Detail", entity_type="product"
        )

    def test_list_templates(self):
        self.login(self.viewer)
        response = self.client.get("/api/templates/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_create_template(self):
        self.login(self.editor)
        response = self.client.post("/api/templates/", {
            "name": "Category Listing", "entity_type": "category",
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_unique_entity_type_per_workspace(self):
        self.login(self.editor)
        response = self.client.post("/api/templates/", {
            "name": "Another Product", "entity_type": "product",
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_viewer_cannot_create(self):
        self.login(self.viewer)
        response = self.client.post("/api/templates/", {
            "name": "Fail", "entity_type": "category",
        })
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_soft_delete(self):
        self.login(self.admin)
        response = self.client.delete(f"/api/templates/{self.template.id}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.template.refresh_from_db()
        self.assertIsNotNone(self.template.deleted_at)

    def test_tenant_isolation(self):
        self.login(self.user_b)
        response = self.client.get("/api/templates/")
        results = response.data.get("results", response.data)
        template_ids = {t["id"] for t in results} if isinstance(results, list) else set()
        self.assertNotIn(self.template.id, template_ids)

    def test_includes_nested_blocks(self):
        PageTemplateBlock.objects.create(
            template=self.template, block_type="hero",
            content={"title": "{{product.name}}"}, order=0,
        )
        self.login(self.viewer)
        response = self.client.get(f"/api/templates/{self.template.id}/")
        self.assertEqual(len(response.data["blocks"]), 1)


class PageTemplateBlockAPITest(TemplatesAPITestBase):
    def setUp(self):
        super().setUp()
        self.template = PageTemplate.objects.create(
            workspace=self.workspace_a, name="Product Detail", entity_type="product"
        )
        self.block = PageTemplateBlock.objects.create(
            template=self.template, block_type="text",
            content={"body": "{{product.description}}"}, order=0,
        )

    def test_list_blocks(self):
        self.login(self.viewer)
        response = self.client.get(f"/api/templates/{self.template.id}/blocks/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)

    def test_create_block(self):
        self.login(self.editor)
        response = self.client.post(
            f"/api/templates/{self.template.id}/blocks/",
            {"block_type": "hero", "content": {"title": "{{product.name}}"}, "order": 1},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_update_block(self):
        self.login(self.editor)
        response = self.client.patch(
            f"/api/templates/{self.template.id}/blocks/{self.block.id}/",
            {"content": {"body": "Updated: {{product.name}}"}},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)


class TemplateResolverTest(TemplatesAPITestBase):
    def setUp(self):
        super().setUp()
        self.category = Category.objects.create(
            workspace=self.workspace_a, name="Electronics"
        )
        self.product = Product.objects.create(
            workspace=self.workspace_a, name="Headphones",
            price="89.99", stock=10, description="Great headphones",
            category=self.category,
        )
        self.template = PageTemplate.objects.create(
            workspace=self.workspace_a, name="Product Detail", entity_type="product"
        )
        PageTemplateBlock.objects.create(
            template=self.template, block_type="hero",
            content={"title": "{{product.name}}", "body": "{{product.description}}"},
            order=0,
        )
        PageTemplateBlock.objects.create(
            template=self.template, block_type="product_info",
            content={"price": "{{product.price}}", "stock": "{{product.stock}}"},
            order=1,
        )
        PageTemplateBlock.objects.create(
            template=self.template, block_type="text",
            content={"body": "Category: {{product.category.name}}"},
            order=2,
        )

    def test_resolve_product_template(self):
        blocks = resolve_template(self.template, self.product)
        self.assertEqual(len(blocks), 3)
        self.assertEqual(blocks[0]["content"]["title"], "Headphones")
        self.assertEqual(blocks[0]["content"]["body"], "Great headphones")
        self.assertEqual(blocks[1]["content"]["price"], "89.99")
        self.assertEqual(blocks[1]["content"]["stock"], "10")
        self.assertEqual(blocks[2]["content"]["body"], "Category: Electronics")

    def test_resolve_category_template(self):
        cat_template = PageTemplate.objects.create(
            workspace=self.workspace_a, name="Category Listing", entity_type="category"
        )
        PageTemplateBlock.objects.create(
            template=cat_template, block_type="hero",
            content={"title": "{{category.name}}"}, order=0,
        )
        PageTemplateBlock.objects.create(
            template=cat_template, block_type="product_list",
            content={"products": "{{category.products}}"}, order=1,
        )
        blocks = resolve_template(cat_template, self.category)
        self.assertEqual(blocks[0]["content"]["title"], "Electronics")
        self.assertIsInstance(blocks[1]["content"]["products"], list)

    def test_preview_endpoint(self):
        self.login(self.viewer)
        response = self.client.get(
            f"/api/templates/{self.template.id}/preview/?entity_id={self.product.id}"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["entity_type"], "product")
        self.assertEqual(len(response.data["blocks"]), 3)
        self.assertEqual(response.data["blocks"][0]["content"]["title"], "Headphones")

    def test_preview_without_entity_id(self):
        self.login(self.viewer)
        response = self.client.get(f"/api/templates/{self.template.id}/preview/")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_preview_entity_not_found(self):
        self.login(self.viewer)
        response = self.client.get(
            f"/api/templates/{self.template.id}/preview/?entity_id=99999"
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
