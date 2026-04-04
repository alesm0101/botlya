from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from blog.models import Post, PostCategory
from tenants.models import Tenant


class BlogAPITestBase(TestCase):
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


class PostCategoryAPITest(BlogAPITestBase):
    def setUp(self):
        super().setUp()
        self.category = PostCategory.objects.create(workspace=self.workspace_a, name="Technology")
        PostCategory.objects.create(workspace=self.workspace_b, name="Sports")

    def test_list_categories_filtered_by_tenant(self):
        self.login(self.admin)
        response = self.client.get("/api/blog/categories/")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["name"], "Technology")

    def test_create_category(self):
        self.login(self.editor)
        response = self.client.post("/api/blog/categories/", {"name": "News"})
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_tenant_isolation(self):
        self.login(self.user_b)
        response = self.client.get("/api/blog/categories/")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["name"], "Sports")


class PostAPITest(BlogAPITestBase):
    def setUp(self):
        super().setUp()
        self.category = PostCategory.objects.create(workspace=self.workspace_a, name="Tech")
        now = timezone.now()
        self.post = Post.objects.create(
            workspace=self.workspace_a, category=self.category, author=self.editor,
            title="Hello World", content="First post.", status="published",
            published_at=now,
        )
        Post.objects.create(
            workspace=self.workspace_b, title="Other Post", content="Other.",
        )

    def test_list_posts_filtered_by_tenant(self):
        self.login(self.admin)
        response = self.client.get("/api/blog/posts/")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["title"], "Hello World")

    def test_create_post_auto_sets_author(self):
        self.login(self.editor)
        response = self.client.post("/api/blog/posts/", {
            "title": "New Post", "content": "Content here.",
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        post = Post.objects.get(title="New Post")
        self.assertEqual(post.author, self.editor)
        self.assertEqual(post.workspace, self.workspace_a)

    def test_post_includes_author_username(self):
        self.login(self.viewer)
        response = self.client.get(f"/api/blog/posts/{self.post.id}/")
        self.assertEqual(response.data["author_username"], "editor")

    def test_viewer_cannot_create(self):
        self.login(self.viewer)
        response = self.client.post("/api/blog/posts/", {
            "title": "Fail", "content": "Fail.",
        })
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_featured_action(self):
        self.post.featured = True
        self.post.save()
        Post.objects.create(
            workspace=self.workspace_a, title="Not Featured", content="C.",
            status="published", published_at=timezone.now(),
        )
        self.login(self.viewer)
        response = self.client.get("/api/blog/posts/featured/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        titles = [p["title"] for p in response.data["results"]]
        self.assertIn("Hello World", titles)
        self.assertNotIn("Not Featured", titles)

    def test_latest_action(self):
        now = timezone.now()
        Post.objects.create(
            workspace=self.workspace_a, title="Newer Post", content="C.",
            status="published", published_at=now + timezone.timedelta(hours=1),
        )
        Post.objects.create(
            workspace=self.workspace_a, title="Draft Post", content="C.", status="draft",
        )
        self.login(self.viewer)
        response = self.client.get("/api/blog/posts/latest/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        titles = [p["title"] for p in response.data]
        self.assertIn("Newer Post", titles)
        self.assertIn("Hello World", titles)
        self.assertNotIn("Draft Post", titles)

    def test_tenant_isolation(self):
        self.login(self.user_b)
        response = self.client.get("/api/blog/posts/")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["title"], "Other Post")

    def test_admin_can_delete(self):
        self.login(self.admin)
        response = self.client.delete(f"/api/blog/posts/{self.post.id}/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
