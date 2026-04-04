from django.test import TestCase
from django.utils import timezone

from accounts.models import User
from blog.models import Post, PostCategory
from tenants.models import Tenant


class PostCategoryModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_category(self):
        category = PostCategory.objects.create(workspace=self.workspace, name="Technology")
        self.assertEqual(category.name, "Technology")
        self.assertEqual(category.slug, "technology")
        self.assertEqual(category.workspace, self.workspace)

    def test_slug_auto_generated(self):
        category = PostCategory.objects.create(workspace=self.workspace, name="Tips & Tricks")
        self.assertEqual(category.slug, "tips-tricks")

    def test_slug_not_overwritten(self):
        category = PostCategory.objects.create(
            workspace=self.workspace, name="Technology", slug="custom-slug"
        )
        self.assertEqual(category.slug, "custom-slug")

    def test_str_representation(self):
        category = PostCategory.objects.create(workspace=self.workspace, name="News")
        self.assertEqual(str(category), "News")

    def test_ordering(self):
        PostCategory.objects.create(workspace=self.workspace, name="Zebra")
        PostCategory.objects.create(workspace=self.workspace, name="Alpha")
        categories = list(
            PostCategory.objects.filter(workspace=self.workspace).values_list("name", flat=True)
        )
        self.assertEqual(categories, ["Alpha", "Zebra"])

    def test_unique_slug_per_workspace(self):
        PostCategory.objects.create(workspace=self.workspace, name="News", slug="news")
        tenant2 = Tenant.objects.create(name="Other Corp")
        workspace2 = tenant2.tenants_workspace_set.first()
        category2 = PostCategory.objects.create(workspace=workspace2, name="News", slug="news")
        self.assertEqual(category2.slug, "news")


class PostModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.category = PostCategory.objects.create(workspace=self.workspace, name="Technology")
        self.user = User.objects.create_user(
            username="author", password="testpass123",
            tenant=self.tenant, workspace=self.workspace,
        )

    def test_create_post(self):
        post = Post.objects.create(
            workspace=self.workspace,
            category=self.category,
            author=self.user,
            title="Hello World",
            content="This is my first post.",
        )
        self.assertEqual(post.title, "Hello World")
        self.assertEqual(post.slug, "hello-world")
        self.assertEqual(post.status, "draft")
        self.assertFalse(post.featured)

    def test_post_without_category(self):
        post = Post.objects.create(
            workspace=self.workspace,
            title="No Category",
            content="Content here.",
        )
        self.assertIsNone(post.category)

    def test_post_without_author(self):
        post = Post.objects.create(
            workspace=self.workspace,
            title="No Author",
            content="Content here.",
        )
        self.assertIsNone(post.author)

    def test_category_deletion_sets_null(self):
        post = Post.objects.create(
            workspace=self.workspace,
            category=self.category,
            title="Test Post",
            content="Content.",
        )
        self.category.delete()
        post.refresh_from_db()
        self.assertIsNone(post.category)

    def test_author_deletion_sets_null(self):
        post = Post.objects.create(
            workspace=self.workspace,
            author=self.user,
            title="Test Post",
            content="Content.",
        )
        self.user.delete()
        post.refresh_from_db()
        self.assertIsNone(post.author)

    def test_str_representation(self):
        post = Post.objects.create(
            workspace=self.workspace, title="My Post", content="Content."
        )
        self.assertEqual(str(post), "My Post")

    def test_default_status_is_draft(self):
        post = Post.objects.create(
            workspace=self.workspace, title="Draft Post", content="Content."
        )
        self.assertEqual(post.status, "draft")

    def test_default_featured_is_false(self):
        post = Post.objects.create(
            workspace=self.workspace, title="Regular Post", content="Content."
        )
        self.assertFalse(post.featured)

    def test_featured_post(self):
        post = Post.objects.create(
            workspace=self.workspace, title="Featured Post", content="Content.", featured=True
        )
        self.assertTrue(post.featured)

    def test_scheduled_post(self):
        future_date = timezone.now() + timezone.timedelta(days=7)
        post = Post.objects.create(
            workspace=self.workspace,
            title="Scheduled Post",
            content="Content.",
            status="scheduled",
            published_at=future_date,
        )
        self.assertEqual(post.status, "scheduled")
        self.assertIsNotNone(post.published_at)

    def test_published_post(self):
        now = timezone.now()
        post = Post.objects.create(
            workspace=self.workspace,
            title="Published Post",
            content="Content.",
            status="published",
            published_at=now,
        )
        self.assertEqual(post.status, "published")

    def test_excerpt_optional(self):
        post = Post.objects.create(
            workspace=self.workspace, title="No Excerpt", content="Full content."
        )
        self.assertEqual(post.excerpt, "")

    def test_excerpt_set(self):
        post = Post.objects.create(
            workspace=self.workspace,
            title="With Excerpt",
            content="Full content here.",
            excerpt="Short summary.",
        )
        self.assertEqual(post.excerpt, "Short summary.")

    def test_slug_auto_generated(self):
        post = Post.objects.create(
            workspace=self.workspace, title="My Great Post", content="Content."
        )
        self.assertEqual(post.slug, "my-great-post")

    def test_slug_not_overwritten(self):
        post = Post.objects.create(
            workspace=self.workspace, title="Post", content="Content.", slug="custom-slug"
        )
        self.assertEqual(post.slug, "custom-slug")

    def test_unique_slug_per_workspace(self):
        Post.objects.create(
            workspace=self.workspace, title="Post", content="Content.", slug="post"
        )
        tenant2 = Tenant.objects.create(name="Other Corp")
        workspace2 = tenant2.tenants_workspace_set.first()
        post2 = Post.objects.create(
            workspace=workspace2, title="Post", content="Content.", slug="post"
        )
        self.assertEqual(post2.slug, "post")

    def test_category_posts_related_name(self):
        Post.objects.create(
            workspace=self.workspace, category=self.category, title="P1", content="C1."
        )
        Post.objects.create(
            workspace=self.workspace, category=self.category, title="P2", content="C2."
        )
        self.assertEqual(self.category.posts.count(), 2)

    def test_ordering_by_published_at_desc(self):
        now = timezone.now()
        Post.objects.create(
            workspace=self.workspace,
            title="Older",
            content="C.",
            published_at=now - timezone.timedelta(days=1),
        )
        Post.objects.create(
            workspace=self.workspace,
            title="Newer",
            content="C.",
            published_at=now,
        )
        posts = list(
            Post.objects.filter(workspace=self.workspace).values_list("title", flat=True)
        )
        self.assertEqual(posts, ["Newer", "Older"])
