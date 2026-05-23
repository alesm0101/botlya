from django.test import TestCase
from django.utils import timezone

from accounts.models import User
from blog.models import Post, PostCategory, PostCategoryTranslation, PostTranslation
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant


class PostCategoryModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_category_with_translation(self):
        cat = PostCategory.objects.create(workspace=self.workspace)
        PostCategoryTranslation.objects.create(
            category=cat, workspace=self.workspace, locale="es",
            name="Tecnología", slug="tecnologia",
        )
        self.assertEqual(str(cat), "Tecnología")


class PostModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.category = PostCategory.objects.create(workspace=self.workspace)
        self.user = create_user_with_tenant(
            tenant=self.tenant,
            username="author", password="testpass123",
            active_workspace=self.workspace,
        )

    def _create(self, title="Hello", **extra):
        post = Post.objects.create(workspace=self.workspace, **extra)
        PostTranslation.objects.create(
            post=post, workspace=self.workspace, locale="es",
            title=title, slug=title.lower().replace(" ", "-"), content="content",
        )
        return post

    def test_create_post(self):
        post = self._create("Hello World", category=self.category, author=self.user)
        self.assertEqual(post.status, "draft")
        self.assertFalse(post.featured)
        self.assertEqual(post.category, self.category)

    def test_str_pulls_from_translation(self):
        post = self._create("My Post")
        self.assertEqual(str(post), "My Post")

    def test_category_deletion_sets_null(self):
        post = self._create("Test", category=self.category)
        self.category.delete()
        post.refresh_from_db()
        self.assertIsNone(post.category)

    def test_author_deletion_sets_null(self):
        post = self._create("Test", author=self.user)
        self.user.delete()
        post.refresh_from_db()
        self.assertIsNone(post.author)

    def test_scheduled_post(self):
        future = timezone.now() + timezone.timedelta(days=7)
        post = self._create("Scheduled", status="scheduled", published_at=future)
        self.assertEqual(post.status, "scheduled")
