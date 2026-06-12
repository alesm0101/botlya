"""Unified hard/soft delete semantics for translations (ticket 86ca7w9va).

Covers:
- explicit delete_strategy per translation viewset (soft for content,
  hard for category taxonomy),
- conditional unique constraints: delete → recreate same locale/slug works,
- translations trash listing + restore with locale/slug conflict handling
  (409 + override auto-suffix; live rows never touched),
- PageBlockTranslation soft destroy (former hard-delete outlier),
- PageBlock trash/restore,
- Product/Post soft lifecycle (destroy/trash/restore/permanent),
- category "in use" delete guards,
- locales_with_content frees a locale once its translations are soft-deleted.
"""
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from blog.models import Post, PostCategory, PostCategoryTranslation, PostTranslation
from core.tests.factories import create_user_with_membership
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from products.models import Category, CategoryTranslation, Product, ProductTranslation
from services.models import Service, ServiceCategory, ServiceTranslation
from tenants.models import Tenant


class TranslationLifecycleTestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Tenant A")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en", "ca"]
        self.workspace.save()
        self.admin = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="test", tenant=self.tenant,
        )
        self.client.force_login(self.admin)


class DeleteRecreateTranslationTest(TranslationLifecycleTestBase):
    """Soft-deleting a translation must release its (parent, locale) and
    (workspace, locale, slug) so the same locale/slug can be recreated —
    the old unconditional constraints made this an IntegrityError 500."""

    def test_page_translation_delete_then_recreate(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            title="Hello", slug="hello",
        )
        res = self.client.delete(f"/api/pages/{page.id}/translations/en/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        # Row is soft-deleted, not gone.
        self.assertTrue(
            PageTranslation.all_objects.filter(
                page=page, locale="en", deleted_at__isnull=False,
            ).exists()
        )
        res = self.client.post(
            f"/api/pages/{page.id}/translations/",
            {"locale": "en", "title": "Hello again", "slug": "hello"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)

    def test_service_translation_delete_then_recreate(self):
        service = Service.objects.create(workspace=self.workspace, price=10)
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es",
            name="Corte", slug="corte",
        )
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="en",
            name="Haircut", slug="haircut",
        )
        res = self.client.delete(f"/api/services/{service.id}/translations/en/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        res = self.client.post(
            f"/api/services/{service.id}/translations/",
            {"locale": "en", "name": "Haircut", "slug": "haircut"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)

    def test_product_translation_delete_is_soft_and_recreatable(self):
        product = Product.objects.create(workspace=self.workspace, price=5)
        ProductTranslation.objects.create(
            product=product, workspace=self.workspace, locale="es",
            name="Taza", slug="taza",
        )
        ProductTranslation.objects.create(
            product=product, workspace=self.workspace, locale="en",
            name="Mug", slug="mug",
        )
        res = self.client.delete(f"/api/products/{product.id}/translations/en/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        self.assertTrue(
            ProductTranslation.all_objects.filter(
                product=product, locale="en", deleted_at__isnull=False,
            ).exists()
        )
        res = self.client.post(
            f"/api/products/{product.id}/translations/",
            {"locale": "en", "name": "Mug", "slug": "mug"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)

    def test_post_translation_delete_is_soft_and_recreatable(self):
        post = Post.objects.create(workspace=self.workspace)
        PostTranslation.objects.create(
            post=post, workspace=self.workspace, locale="es",
            title="Hola", slug="hola", content="x",
        )
        PostTranslation.objects.create(
            post=post, workspace=self.workspace, locale="en",
            title="Hello", slug="hello", content="x",
        )
        res = self.client.delete(f"/api/blog/posts/{post.id}/translations/en/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        self.assertTrue(
            PostTranslation.all_objects.filter(
                post=post, locale="en", deleted_at__isnull=False,
            ).exists()
        )
        res = self.client.post(
            f"/api/blog/posts/{post.id}/translations/",
            {"locale": "en", "title": "Hello", "slug": "hello", "content": "y"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)

    def test_category_translation_delete_stays_hard(self):
        category = Category.objects.create(workspace=self.workspace)
        CategoryTranslation.objects.create(
            category=category, workspace=self.workspace, locale="es",
            name="Ropa", slug="ropa",
        )
        CategoryTranslation.objects.create(
            category=category, workspace=self.workspace, locale="en",
            name="Clothes", slug="clothes",
        )
        res = self.client.delete(
            f"/api/products/categories/{category.id}/translations/en/",
        )
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        # Hard delete: the row is genuinely gone.
        self.assertFalse(
            CategoryTranslation.objects.filter(category=category, locale="en").exists()
        )

    def test_block_translation_delete_is_soft_and_recreatable(self):
        page = Page.objects.create(workspace=self.workspace)
        block = PageBlock.objects.create(page=page, block_type="text", order=0)
        PageBlockTranslation.objects.create(
            block=block, locale="en", content={"body": "hello"},
        )
        res = self.client.delete(
            f"/api/pages/{page.id}/blocks/{block.id}/translations/en/",
        )
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        # Former outlier: viewset hard-deleted a SoftDeleteMixin model.
        self.assertTrue(
            PageBlockTranslation.all_objects.filter(
                block=block, locale="en", deleted_at__isnull=False,
            ).exists()
        )
        res = self.client.post(
            f"/api/pages/{page.id}/blocks/{block.id}/translations/",
            {"locale": "en", "content": {"body": "hello again"}},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)

    def test_default_locale_translation_still_protected(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        res = self.client.delete(f"/api/pages/{page.id}/translations/es/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)


class TranslationTrashAndRestoreTest(TranslationLifecycleTestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        self.tr_en = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="en",
            title="Hello", slug="hello",
        )
        self.tr_en.soft_delete()

    def test_trash_lists_soft_deleted_translations(self):
        res = self.client.get(f"/api/pages/{self.page.id}/translations/trash/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        locales = [t["locale"] for t in res.json()]
        self.assertEqual(locales, ["en"])

    def test_trash_404_for_hard_strategy(self):
        category = ServiceCategory.objects.create(workspace=self.workspace)
        res = self.client.get(
            f"/api/services/categories/{category.id}/translations/trash/",
        )
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_restore_without_conflict(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/", {}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.tr_en.refresh_from_db()
        self.assertIsNone(self.tr_en.deleted_at)

    def test_restore_locale_conflict_has_no_override(self):
        # A NEW live translation for the same locale was created after the delete.
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="en",
            title="Newer", slug="newer",
        )
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/",
            {"override": True}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "locale_conflict")

    def test_restore_slug_conflict_409_then_override_suffixes(self):
        # Another page's live EN translation took the released slug.
        other = Page.objects.create(workspace=self.workspace)
        live = PageTranslation.objects.create(
            page=other, workspace=self.workspace, locale="en",
            title="Squatter", slug="hello",
        )
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/", {}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        body = res.json()
        self.assertEqual(body["code"], "slug_conflict")
        self.assertEqual(body["conflicts"][0]["slug"], "hello")
        self.assertEqual(body["conflicts"][0]["held_by"], str(other.id))
        # Override: restored row yields, live row untouched.
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/",
            {"override": True}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.tr_en.refresh_from_db()
        live.refresh_from_db()
        self.assertIsNone(self.tr_en.deleted_at)
        self.assertEqual(self.tr_en.slug, "hello-2")
        self.assertEqual(live.slug, "hello")


class EntityRestoreConflictTest(TranslationLifecycleTestBase):
    """Entity-level restore (Page here; Service/Product/Post share the same
    `_restore_entity_with_slug_conflicts` helper)."""

    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        self.tr = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            title="Inicio", slug="inicio",
        )
        self.page.soft_delete()

    def test_restore_conflict_409_then_override_suffixes(self):
        other = Page.objects.create(workspace=self.workspace)
        live = PageTranslation.objects.create(
            page=other, workspace=self.workspace, locale="es",
            title="Nuevo inicio", slug="inicio",
        )
        res = self.client.post(f"/api/pages/{self.page.id}/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "slug_conflict")
        res = self.client.post(
            f"/api/pages/{self.page.id}/restore/", {"override": True}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.page.refresh_from_db()
        self.tr.refresh_from_db()
        live.refresh_from_db()
        self.assertIsNone(self.page.deleted_at)
        self.assertEqual(self.tr.slug, "inicio-2")
        self.assertEqual(live.slug, "inicio")

    def test_restore_without_conflict_keeps_slug(self):
        res = self.client.post(f"/api/pages/{self.page.id}/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.tr.refresh_from_db()
        self.assertEqual(self.tr.slug, "inicio")


class BlockTrashRestoreTest(TranslationLifecycleTestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        self.block = PageBlock.objects.create(
            page=self.page, block_type="text", order=0,
        )
        self.block_tr = PageBlockTranslation.objects.create(
            block=self.block, locale="es", content={"body": "hola"},
        )
        self.block.soft_delete()

    def test_blocks_trash_lists_deleted_blocks(self):
        res = self.client.get(f"/api/pages/{self.page.id}/blocks/trash/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        ids = [b["id"] for b in res.json()]
        self.assertEqual(ids, [str(self.block.id)])

    def test_block_restore_cascades_translations(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/restore/",
            {}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.block.refresh_from_db()
        self.block_tr.refresh_from_db()
        self.assertIsNone(self.block.deleted_at)
        self.assertIsNone(self.block_tr.deleted_at)

    def test_block_restore_404_when_page_trashed(self):
        self.page.soft_delete()
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/restore/",
            {}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)


class ProductPostLifecycleTest(TranslationLifecycleTestBase):
    def test_product_destroy_is_soft_with_cascade(self):
        product = Product.objects.create(workspace=self.workspace, price=5)
        tr = ProductTranslation.objects.create(
            product=product, workspace=self.workspace, locale="es",
            name="Taza", slug="taza",
        )
        res = self.client.delete(f"/api/products/{product.id}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        self.assertFalse(Product.objects.filter(pk=product.pk).exists())
        self.assertTrue(Product.all_objects.filter(pk=product.pk).exists())
        tr.refresh_from_db()
        self.assertIsNotNone(tr.deleted_at)

    def test_product_trash_restore_permanent(self):
        product = Product.objects.create(workspace=self.workspace, price=5)
        ProductTranslation.objects.create(
            product=product, workspace=self.workspace, locale="es",
            name="Taza", slug="taza",
        )
        product.soft_delete()
        res = self.client.get("/api/products/trash/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual([p["id"] for p in res.json()], [str(product.id)])
        res = self.client.post(f"/api/products/{product.id}/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        product.refresh_from_db()
        self.assertIsNone(product.deleted_at)
        product.soft_delete()
        res = self.client.delete(f"/api/products/{product.id}/permanent/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        self.assertFalse(Product.all_objects.filter(pk=product.pk).exists())

    def test_post_destroy_is_soft_and_lifecycle_works(self):
        post = Post.objects.create(workspace=self.workspace)
        PostTranslation.objects.create(
            post=post, workspace=self.workspace, locale="es",
            title="Hola", slug="hola", content="x",
        )
        res = self.client.delete(f"/api/blog/posts/{post.id}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        self.assertFalse(Post.objects.filter(pk=post.pk).exists())
        self.assertTrue(Post.all_objects.filter(pk=post.pk).exists())
        res = self.client.get("/api/blog/posts/trash/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual([p["id"] for p in res.json()], [str(post.id)])
        res = self.client.post(f"/api/blog/posts/{post.id}/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        post.refresh_from_db()
        self.assertIsNone(post.deleted_at)
        post.soft_delete()
        res = self.client.delete(f"/api/blog/posts/{post.id}/permanent/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)
        self.assertFalse(Post.all_objects.filter(pk=post.pk).exists())


class CategoryInUseGuardTest(TranslationLifecycleTestBase):
    def test_service_category_with_live_services_blocks_delete(self):
        category = ServiceCategory.objects.create(workspace=self.workspace)
        Service.objects.create(workspace=self.workspace, price=10, category=category)
        res = self.client.delete(f"/api/services/categories/{category.id}/")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "category_in_use")
        self.assertTrue(ServiceCategory.objects.filter(pk=category.pk).exists())

    def test_service_category_with_trashed_services_blocks_delete(self):
        # Trashed services count too — restoring one must not bring it back
        # categoryless because the taxonomy was deleted in the meantime.
        category = ServiceCategory.objects.create(workspace=self.workspace)
        service = Service.objects.create(
            workspace=self.workspace, price=10, category=category,
        )
        service.soft_delete()
        res = self.client.delete(f"/api/services/categories/{category.id}/")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "category_in_use")

    def test_service_category_deletes_after_service_permanent_delete(self):
        category = ServiceCategory.objects.create(workspace=self.workspace)
        service = Service.objects.create(
            workspace=self.workspace, price=10, category=category,
        )
        service.soft_delete()
        service.delete()  # hard purge — the category is genuinely free now
        res = self.client.delete(f"/api/services/categories/{category.id}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)

    def test_product_category_in_use_blocks_delete(self):
        category = Category.objects.create(workspace=self.workspace)
        Product.objects.create(workspace=self.workspace, price=5, category=category)
        res = self.client.delete(f"/api/products/categories/{category.id}/")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "category_in_use")

    def test_post_category_in_use_blocks_delete(self):
        category = PostCategory.objects.create(workspace=self.workspace)
        PostCategoryTranslation.objects.create(
            category=category, workspace=self.workspace, locale="es",
            name="Noticias", slug="noticias",
        )
        Post.objects.create(workspace=self.workspace, category=category)
        res = self.client.delete(f"/api/blog/categories/{category.id}/")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "category_in_use")

    def test_empty_category_deletes(self):
        category = PostCategory.objects.create(workspace=self.workspace)
        res = self.client.delete(f"/api/blog/categories/{category.id}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT, res.content)


class DuplicateTrashedLocaleTest(TranslationLifecycleTestBase):
    """delete → recreate → trash the entity used to flip two rows of the
    same (parent, locale) live at once on restore (IntegrityError 500).
    The timestamp-matched cascade restores only the cascade set."""

    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        # First EN version, individually deleted...
        self.old_en = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="en",
            title="Old hello", slug="old-hello",
        )
        self.old_en.soft_delete()
        # ...then recreated.
        self.new_en = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="en",
            title="New hello", slug="new-hello",
        )

    def test_entity_restore_with_duplicate_trashed_locale(self):
        self.page.soft_delete()
        res = self.client.post(f"/api/pages/{self.page.id}/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        # Only the cascade set comes back; the individually deleted EN stays trashed.
        self.new_en.refresh_from_db()
        self.old_en.refresh_from_db()
        self.assertIsNone(self.new_en.deleted_at)
        self.assertIsNotNone(self.old_en.deleted_at)
        self.assertEqual(
            PageTranslation.objects.filter(page=self.page, locale="en").count(), 1,
        )

    def test_entity_soft_delete_preserves_individual_trash_timestamps(self):
        before = self.old_en.deleted_at
        self.page.soft_delete()
        self.old_en.refresh_from_db()
        self.assertEqual(self.old_en.deleted_at, before)

    def test_translation_restore_picks_latest_trashed_version(self):
        self.new_en.soft_delete()  # now two trashed EN rows
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/", {}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual(res.json()["title"], "New hello")
        self.old_en.refresh_from_db()
        self.assertIsNotNone(self.old_en.deleted_at)


class RestorePermissionTest(TranslationLifecycleTestBase):
    """Restore mirrors delete authority: admin-only everywhere."""

    def setUp(self):
        super().setUp()
        self.editor = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="editor", password="test", tenant=self.tenant,
        )
        self.page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        self.tr_en = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="en",
            title="Hello", slug="hello",
        )
        self.tr_en.soft_delete()

    def test_editor_cannot_restore_translation(self):
        self.client.force_login(self.editor)
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/", {}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN, res.content)

    def test_editor_cannot_delete_translation(self):
        self.client.force_login(self.editor)
        res = self.client.delete(f"/api/pages/{self.page.id}/translations/es/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN, res.content)

    def test_override_string_false_is_not_truthy(self):
        # Squat the slug so restore conflicts.
        other = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=other, workspace=self.workspace, locale="en",
            title="Squatter", slug="hello",
        )
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/",
            {"override": "false"}, format="json",
        )
        # JSON string "false" must NOT trigger the override path.
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "slug_conflict")


class BlockTranslationTrashRestoreTest(TranslationLifecycleTestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        self.block = PageBlock.objects.create(page=self.page, block_type="text", order=0)
        self.tr_en = PageBlockTranslation.objects.create(
            block=self.block, locale="en", content={"body": "hello"},
        )
        self.tr_en.soft_delete()

    def _base(self):
        return f"/api/pages/{self.page.id}/blocks/{self.block.id}/translations"

    def test_trash_lists_deleted_block_translations(self):
        res = self.client.get(f"{self._base()}/trash/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.assertEqual([t["locale"] for t in res.json()], ["en"])

    def test_restore_block_translation(self):
        res = self.client.post(f"{self._base()}/en/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        self.tr_en.refresh_from_db()
        self.assertIsNone(self.tr_en.deleted_at)

    def test_restore_block_translation_locale_conflict(self):
        PageBlockTranslation.objects.create(
            block=self.block, locale="en", content={"body": "newer"},
        )
        res = self.client.post(f"{self._base()}/en/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT, res.content)
        self.assertEqual(res.json()["code"], "locale_conflict")


class CrossTenantRestoreTest(TranslationLifecycleTestBase):
    """Translation trash/restore must be blocked cross-tenant even when the
    caller has NO active workspace: IsTenantAdmin.has_permission defers when
    request.tenant is None and the parent lookups drop the workspace filter,
    so only the object-level check stands between tenants."""

    def setUp(self):
        super().setUp()
        # Victim content in tenant A (self.tenant).
        self.page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        self.tr_en = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="en",
            title="Hello", slug="hello",
        )
        self.tr_en.soft_delete()
        self.block = PageBlock.objects.create(page=self.page, block_type="text", order=0)
        self.block_tr = PageBlockTranslation.objects.create(
            block=self.block, locale="en", content={"body": "hi"},
        )
        self.block_tr.soft_delete()
        # Attacker: authenticated user from ANOTHER tenant, owner there but
        # with no membership in tenant A and no active workspace.
        from accounts.models import User
        from tenants.models import Tenant, TenantMembership

        self.other_tenant = Tenant.objects.create(name="Tenant B")
        self.outsider = User.objects.create_user(
            username="outsider", email="outsider@example.com", password="test",
        )
        TenantMembership.objects.create(
            user=self.outsider, tenant=self.other_tenant, is_owner=True,
        )
        self.client.logout()
        self.client.force_login(self.outsider)

    def test_outsider_cannot_list_translation_trash(self):
        res = self.client.get(f"/api/pages/{self.page.id}/translations/trash/")
        self.assertIn(
            res.status_code,
            (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND),
            res.content,
        )

    def test_outsider_cannot_restore_translation(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/en/restore/", {}, format="json",
        )
        self.assertIn(
            res.status_code,
            (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND),
            res.content,
        )
        self.tr_en.refresh_from_db()
        self.assertIsNotNone(self.tr_en.deleted_at)

    def test_outsider_cannot_list_block_translation_trash(self):
        res = self.client.get(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/translations/trash/",
        )
        self.assertIn(
            res.status_code,
            (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND),
            res.content,
        )

    def test_outsider_cannot_restore_block_translation(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/translations/en/restore/",
            {}, format="json",
        )
        self.assertIn(
            res.status_code,
            (status.HTTP_403_FORBIDDEN, status.HTTP_404_NOT_FOUND),
            res.content,
        )
        self.block_tr.refresh_from_db()
        self.assertIsNotNone(self.block_tr.deleted_at)


class BlockTranslationCascadeEdgeTest(TranslationLifecycleTestBase):
    """Flagship edge of the timestamp cascade: a BLOCK translation trashed
    individually BEFORE the page is trashed must stay trashed after the
    page is restored."""

    def test_individually_trashed_block_translation_survives_page_cycle(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        block = PageBlock.objects.create(page=page, block_type="text", order=0)
        kept = PageBlockTranslation.objects.create(
            block=block, locale="es", content={"body": "hola"},
        )
        trashed_first = PageBlockTranslation.objects.create(
            block=block, locale="en", content={"body": "hello"},
        )
        trashed_first.soft_delete()
        page.soft_delete()
        res = self.client.post(f"/api/pages/{page.id}/restore/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        kept.refresh_from_db()
        trashed_first.refresh_from_db()
        block.refresh_from_db()
        self.assertIsNone(block.deleted_at)
        self.assertIsNone(kept.deleted_at)
        # The deliberately deleted EN block translation stays in its trash.
        self.assertIsNotNone(trashed_first.deleted_at)


class ProductAuditTrailTest(TranslationLifecycleTestBase):
    """Product delete/restore/permanent must leave the same audit trail as
    Post — irreversible destruction without a trace is an accountability hole."""

    def test_product_lifecycle_writes_audit_rows(self):
        from core.models import AuditLog

        product = Product.objects.create(workspace=self.workspace, price=5)
        ProductTranslation.objects.create(
            product=product, workspace=self.workspace, locale="es",
            name="Taza", slug="taza",
        )
        self.client.delete(f"/api/products/{product.id}/")
        self.client.post(f"/api/products/{product.id}/restore/", {}, format="json")
        product.refresh_from_db()
        product.soft_delete()
        self.client.delete(f"/api/products/{product.id}/permanent/")
        actions = list(
            AuditLog.objects.filter(
                model_name="Product", object_id=str(product.id),
            ).values_list("action", flat=True)
        )
        self.assertIn("delete", actions)
        self.assertIn("restore", actions)
        self.assertIn("permanent_delete", actions)


class LocalesWithContentSoftDeleteTest(TranslationLifecycleTestBase):
    """Soft-deleting the only content in a locale must free it so the
    language can be removed from workspace settings."""

    def test_soft_deleted_translations_do_not_count_as_content(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            title="Hola", slug="hola",
        )
        tr_ca = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="ca",
            title="Hola (ca)", slug="hola-ca",
        )
        res = self.client.get("/api/workspaces/")
        ws = next(w for w in res.json() if w["id"] == str(self.workspace.id))
        self.assertIn("ca", ws["locales_with_content"])
        tr_ca.soft_delete()
        res = self.client.get("/api/workspaces/")
        ws = next(w for w in res.json() if w["id"] == str(self.workspace.id))
        self.assertNotIn("ca", ws["locales_with_content"])
        # Locale freed → removable from settings.
        res = self.client.patch(
            f"/api/workspaces/{self.workspace.id}/",
            {"supported_locales": ["es", "en"]}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)


class UpdateCollisionTest(TranslationLifecycleTestBase):
    """PATCHing a slug into one held by a live sibling must 400 (field-level),
    not IntegrityError — DRF's auto UniqueTogetherValidator went away with
    unique_together."""

    def test_patch_slug_collision_returns_400(self):
        page_a = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page_a, workspace=self.workspace, locale="en",
            title="A", slug="a",
        )
        page_b = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page_b, workspace=self.workspace, locale="en",
            title="B", slug="b",
        )
        res = self.client.patch(
            f"/api/pages/{page_b.id}/translations/en/", {"slug": "a"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("slug", res.json())

    def test_patch_slug_into_soft_deleted_slug_is_allowed(self):
        page_a = Page.objects.create(workspace=self.workspace)
        tr_a = PageTranslation.objects.create(
            page=page_a, workspace=self.workspace, locale="en",
            title="A", slug="a",
        )
        tr_a.soft_delete()
        page_b = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page_b, workspace=self.workspace, locale="en",
            title="B", slug="b",
        )
        res = self.client.patch(
            f"/api/pages/{page_b.id}/translations/en/", {"slug": "a"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
