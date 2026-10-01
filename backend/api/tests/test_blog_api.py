from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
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


class PostAuthorNameTest(BlogAPITestBase):
    """`author_name` is the author's display name. `username` is an optional
    display handle (often empty) and the email is never exposed as a name."""

    def _author_name(self, author):
        post = Post.objects.create(workspace=self.workspace, author=author)
        self.login(self.admin)
        res = self.client.get(f"/api/blog/posts/{post.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertNotIn("author_username", res.data)
        return res.data["author_name"]

    def test_full_name(self):
        self.admin.first_name, self.admin.last_name = "Ada", "Lovelace"
        self.admin.save()
        self.assertEqual(self._author_name(self.admin), "Ada Lovelace")

    def test_falls_back_to_username(self):
        self.admin.first_name = self.admin.last_name = ""
        self.admin.username = "ada"
        self.admin.save()
        self.assertEqual(self._author_name(self.admin), "ada")

    def test_null_when_no_name_never_email(self):
        self.admin.first_name = self.admin.last_name = ""
        self.admin.username = "  "
        self.admin.save()
        self.assertIsNone(self._author_name(self.admin))

    def test_null_without_author(self):
        self.assertIsNone(self._author_name(None))

    def test_hidden_without_an_authenticated_request(self):
        # If the serializer is ever reused by a public / API-key endpoint,
        # real names must not leak.
        from types import SimpleNamespace

        from django.contrib.auth.models import AnonymousUser

        from api.serializers import PostSerializer

        self.admin.first_name = "Ada"
        self.admin.save()
        post = Post.objects.create(workspace=self.workspace, author=self.admin)
        anon = SimpleNamespace(user=AnonymousUser())
        self.assertIsNone(PostSerializer(post, context={"request": anon}).data["author_name"])
        self.assertIsNone(PostSerializer(post).data["author_name"])


class PostTrashQueryCountTest(BlogAPITestBase):
    def _trash_queries(self, n):
        Post.all_objects.all().delete()
        for _ in range(n):
            post = Post.objects.create(workspace=self.workspace, author=self.admin)
            post.soft_delete()
        self.login(self.admin)
        with CaptureQueriesContext(connection) as ctx:
            res = self.client.get("/api/blog/posts/trash/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data), n)
        return len(ctx.captured_queries)

    def test_author_name_does_not_add_a_query_per_post(self):
        self.assertEqual(self._trash_queries(1), self._trash_queries(3))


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
