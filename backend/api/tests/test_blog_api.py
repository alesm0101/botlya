from django.test import TestCase
from rest_framework.test import APIClient

from blog.models import Post, PostCategory, PostCategoryTranslation, PostTranslation
from core.tests.factories import create_user_with_membership
from tenants.models import Tenant


class BlogAPITestBase(TestCase):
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


class PostCRUDTest(BlogAPITestBase):
    def test_create_post_and_add_translation(self):
        self.login(self.admin)
        res = self.client.post(
            "/api/blog/posts/",
            {"status": "draft"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        post_id = res.data["id"]
        tr_res = self.client.post(
            f"/api/blog/posts/{post_id}/translations/",
            {"locale": "es", "slug": "hola", "title": "Hola", "content": "Cuerpo"},
            format="json",
        )
        self.assertEqual(tr_res.status_code, 201, tr_res.content)

    def test_retrieve_includes_translations(self):
        post = Post.objects.create(workspace=self.workspace)
        PostTranslation.objects.create(
            post=post, workspace=self.workspace, locale="es",
            slug="foo", title="Foo", content="Content",
        )
        self.login(self.admin)
        res = self.client.get(f"/api/blog/posts/{post.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["translations"]), 1)


class PostCategoryTranslationTest(BlogAPITestBase):
    def test_create_translation(self):
        cat = PostCategory.objects.create(workspace=self.workspace)
        self.login(self.admin)
        res = self.client.post(
            f"/api/blog/categories/{cat.id}/translations/",
            {"locale": "es", "slug": "noticias", "name": "Noticias"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
