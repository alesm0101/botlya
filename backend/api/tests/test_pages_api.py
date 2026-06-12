from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from core.tests.factories import create_user_with_membership
from pages.models import (
    Page,
    PageBlock,
    PageBlockGalleryImage,
    PageBlockGalleryImageTranslation,
    PageBlockTranslation,
    PageTranslation,
)
from tenants.models import Tenant


def _png_upload(name="img.png"):
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (4, 4), color="red").save(buf, format="PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


class PagesAPITestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Tenant A")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.admin = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="test", tenant=self.tenant,
        )
        self.editor = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="editor", password="test", tenant=self.tenant,
        )
        self.viewer = create_user_with_membership(
            workspace=self.workspace, role="viewer",
            username="viewer", password="test", tenant=self.tenant,
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class PageCRUDTest(PagesAPITestBase):
    def test_create_canonical_page(self):
        self.login(self.admin)
        res = self.client.post(
            "/api/pages/",
            {"type": "page", "order": 0, "status": "draft"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)
        self.assertIn("translations", res.data)
        self.assertEqual(res.data["translations"], [])

    def test_list_and_retrieve(self):
        page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.viewer)
        res = self.client.get("/api/pages/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["count"], 1)
        detail = self.client.get(f"/api/pages/{page.id}/").json()
        self.assertEqual(detail["translations"][0]["slug"], "hola")

    def test_viewer_cannot_create(self):
        self.login(self.viewer)
        res = self.client.post("/api/pages/", {"status": "draft"}, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class PageTranslationNestedTest(PagesAPITestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)

    def test_create_translation(self):
        self.login(self.admin)
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/",
            {"locale": "es", "slug": "hola", "title": "Hola"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["locale"], "es")

    def test_cannot_create_duplicate_locale(self):
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.admin)
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/",
            {"locale": "es", "slug": "another", "title": "Another"},
            format="json",
        )
        self.assertEqual(res.status_code, 400)

    def test_update_translation_by_locale(self):
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.admin)
        res = self.client.patch(
            f"/api/pages/{self.page.id}/translations/es/",
            {"title": "Nuevo título"},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["title"], "Nuevo título")

    def test_cannot_delete_default_locale(self):
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.login(self.admin)
        res = self.client.delete(f"/api/pages/{self.page.id}/translations/es/")
        self.assertEqual(res.status_code, 400)


class PageBlockTranslationTest(PagesAPITestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        self.block = PageBlock.objects.create(page=self.page, block_type="text", order=0)

    def test_create_block_translation(self):
        self.login(self.admin)
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/{self.block.id}/translations/",
            {"locale": "es", "content": {"body": "Hola"}},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["content"], {"body": "Hola"})

    def test_block_with_disabled_locales(self):
        block2 = PageBlock.objects.create(
            page=self.page, block_type="text", order=1, disabled_locales=["en"],
        )
        self.login(self.admin)
        res = self.client.get(f"/api/pages/{self.page.id}/blocks/")
        blocks = res.json()
        matches = [b for b in blocks if b["id"] == str(block2.id)]
        self.assertEqual(matches[0]["disabled_locales"], ["en"])

    def test_clear_image_removes_image(self):
        import os
        image_block = PageBlock.objects.create(
            page=self.page, block_type="image", order=2,
            image=_png_upload("to_delete.png"),
        )
        self.assertTrue(image_block.image)
        on_disk = image_block.image.path
        self.assertTrue(os.path.exists(on_disk))
        self.login(self.editor)
        with self.captureOnCommitCallbacks(execute=True):
            res = self.client.post(
                f"/api/pages/{self.page.id}/blocks/{image_block.id}/clear-image/",
            )
        self.assertEqual(res.status_code, 200, res.content)
        image_block.refresh_from_db()
        self.assertFalse(image_block.image)
        # Since ticket 86ca8a8rk the cleanup signals delete the file from
        # storage once the save commits (core/files.py).
        self.assertFalse(os.path.exists(on_disk))

    def test_clear_image_viewer_forbidden(self):
        image_block = PageBlock.objects.create(
            page=self.page, block_type="image", order=2,
            image=_png_upload("x.png"),
        )
        self.login(self.viewer)
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/{image_block.id}/clear-image/",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_delete_block_is_soft(self):
        """DELETE /pages/:p/blocks/:b/ soft-deletes the block and cascades to
        its translations. Hides from the default listing; rows survive."""
        block = PageBlock.objects.create(page=self.page, block_type="text", order=2)
        tr = PageBlockTranslation.objects.create(
            block=block, locale="es", content={"body": "x"},
        )
        self.login(self.admin)
        res = self.client.delete(f"/api/pages/{self.page.id}/blocks/{block.id}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        # Default manager hides the soft-deleted row.
        self.assertFalse(PageBlock.objects.filter(pk=block.pk).exists())
        # all_objects still sees it.
        self.assertTrue(PageBlock.all_objects.filter(pk=block.pk).exists())
        block.refresh_from_db()
        self.assertIsNotNone(block.deleted_at)
        tr.refresh_from_db()
        self.assertIsNotNone(tr.deleted_at)
        # GET nested list does not surface the deleted block.
        res = self.client.get(f"/api/pages/{self.page.id}/blocks/")
        block_ids = [b["id"] for b in res.json()]
        self.assertNotIn(str(block.id), block_ids)


class PageBlockGalleryImageTest(PagesAPITestBase):
    def setUp(self):
        super().setUp()
        self.page = Page.objects.create(workspace=self.workspace)
        self.gallery = PageBlock.objects.create(
            page=self.page, block_type="gallery", order=0,
        )
        self.text_block = PageBlock.objects.create(
            page=self.page, block_type="text", order=1,
        )

    def _url(self, suffix=""):
        return f"/api/pages/{self.page.id}/blocks/{self.gallery.id}/gallery-images/{suffix}"

    def test_upload_image(self):
        self.login(self.editor)
        res = self.client.post(
            self._url(),
            {"image": _png_upload(), "is_cover": "true"},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)
        self.assertIn("pages/blocks/gallery/", res.data["image"])
        self.assertTrue(res.data["is_cover"])

    def test_upload_to_non_gallery_block_returns_400(self):
        self.login(self.editor)
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/{self.text_block.id}/gallery-images/",
            {"image": _png_upload()},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_external_url_create(self):
        self.login(self.editor)
        res = self.client.post(
            self._url(),
            {"external_url": "https://cdn.example.com/x.jpg"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)
        self.assertEqual(res.data["external_url"], "https://cdn.example.com/x.jpg")

    def test_image_and_external_url_mutually_exclusive(self):
        self.login(self.editor)
        res = self.client.post(
            self._url(),
            {"image": _png_upload(), "external_url": "https://cdn.example.com/x.jpg"},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_neither_image_nor_external_url_fails(self):
        self.login(self.editor)
        res = self.client.post(self._url(), {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_setting_is_cover_demotes_prior_cover(self):
        img_a = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0, is_cover=True,
        )
        img_b = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/b.jpg", order=1, is_cover=False,
        )
        self.login(self.editor)
        res = self.client.patch(
            self._url(f"{img_b.id}/"), {"is_cover": True}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        img_a.refresh_from_db(); img_b.refresh_from_db()
        self.assertFalse(img_a.is_cover)
        self.assertTrue(img_b.is_cover)

    def test_reorder(self):
        img_a = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        img_b = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/b.jpg", order=1,
        )
        self.login(self.editor)
        res = self.client.post(
            self._url("reorder/"),
            {"items": [
                {"id": str(img_a.id), "order": 5},
                {"id": str(img_b.id), "order": 2},
            ]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        img_a.refresh_from_db(); img_b.refresh_from_db()
        self.assertEqual(img_a.order, 5)
        self.assertEqual(img_b.order, 2)

    def test_reorder_rejects_foreign_ids(self):
        foreign_block = PageBlock.objects.create(
            page=self.page, block_type="gallery", order=2,
        )
        foreign_img = PageBlockGalleryImage.objects.create(
            block=foreign_block, external_url="https://x/y.jpg", order=0,
        )
        self.login(self.editor)
        res = self.client.post(
            self._url("reorder/"),
            {"items": [{"id": str(foreign_img.id), "order": 0}]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_delete_image(self):
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.admin)
        res = self.client.delete(self._url(f"{img.id}/"))
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(
            PageBlockGalleryImage.objects.filter(pk=img.id).exists(),
        )

    def test_viewer_cannot_upload(self):
        self.login(self.viewer)
        res = self.client.post(
            self._url(), {"external_url": "https://x/a.jpg"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_translation_upsert(self):
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        res = self.client.post(
            self._url(f"{img.id}/translations/"),
            {"locale": "es", "alt": "Foto", "caption": "Una foto"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)
        res = self.client.patch(
            self._url(f"{img.id}/translations/es/"),
            {"caption": "Una foto editada"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        tr = PageBlockGalleryImageTranslation.objects.get(gallery_image=img, locale="es")
        self.assertEqual(tr.caption, "Una foto editada")

    def test_public_payload_materializes_gallery(self):
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="hola", title="Hola",
        )
        self.page.status = "active"
        self.page.save()
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0, is_cover=True,
        )
        PageBlockGalleryImageTranslation.objects.create(
            gallery_image=img, locale="es", alt="Foto", caption="Una foto",
            link_url="https://shop/x", link_label="Ver más",
        )
        PageBlockTranslation.objects.create(
            block=self.gallery, locale="es", content={},
        )
        res = self.client.get(
            f"/api/public/{self.tenant.slug}/{self.workspace.slug}/es/pages/hola/",
        )
        self.assertEqual(res.status_code, 200, res.content)
        gallery = [b for b in res.json()["blocks"] if b["block_type"] == "gallery"][0]
        images = gallery["content"]["images"]
        self.assertEqual(len(images), 1)
        self.assertEqual(images[0]["external_url"], "https://x/a.jpg")
        self.assertEqual(images[0]["alt"], "Foto")
        self.assertEqual(images[0]["caption"], "Una foto")
        self.assertEqual(images[0]["link_url"], "https://shop/x")
        self.assertEqual(images[0]["link_label"], "Ver más")
        self.assertTrue(images[0]["is_cover"])

    def test_translation_accepts_link_fields(self):
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        res = self.client.post(
            self._url(f"{img.id}/translations/"),
            {"locale": "es", "link_url": "https://shop/x", "link_label": "Ver más"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.content)
        self.assertEqual(res.data["link_url"], "https://shop/x")
        self.assertEqual(res.data["link_label"], "Ver más")

    def test_translation_rejects_unsafe_link_schemes(self):
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        for bad in (
            "javascript:alert(1)",
            "JAVASCRIPT:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "vbscript:msgbox(1)",
            "file:///etc/passwd",
            # Protocol-relative: browser resolves `//host/x` as scheme://host/x
            # (open redirect). Must be rejected even though it starts with `/`.
            "//attacker.com/login",
            "  //attacker.com/login",  # leading whitespace bypass attempt
            "//attacker.com",
            # WHATWG backslash equivalent: chrome / firefox / safari normalise
            # `/\host/x` to `//host/x` for http/https schemes.
            "/\\attacker.com/x",
            "/\\\\attacker.com",
            "  /\\attacker.com",
            # Embedded ASCII tab / CR / LF — browsers strip these during URL
            # parsing per WHATWG, so `/<TAB>\host` collapses to `/\host` and
            # navigates off-origin. Must reject regardless of position.
            "/\t\\attacker.com",
            "/\r\\attacker.com",
            "/\n\\attacker.com",
            "/\t/attacker.com",   # tab + // after strip
            "http\t://evil.com",  # tab inside scheme
        ):
            res = self.client.post(
                self._url(f"{img.id}/translations/"),
                {"locale": "es", "link_url": bad},
                format="json",
            )
            self.assertEqual(
                res.status_code, status.HTTP_400_BAD_REQUEST,
                f"scheme {bad!r} should be rejected, got {res.status_code}",
            )

    def test_translation_accepts_relative_paths_and_mailto(self):
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        for good in ("/p/foo/bar", "mailto:hi@example.com", "tel:+5491100000000"):
            res = self.client.post(
                self._url(f"{img.id}/translations/"),
                {"locale": f"es-{good[:2]}", "link_url": good},
                format="json",
            )
            # 201 means the scheme passed; the request may still 400 on
            # duplicate locale — but never on the scheme.
            if res.status_code == status.HTTP_400_BAD_REQUEST:
                self.assertNotIn("link_url", res.data)

    def test_reorder_viewer_forbidden(self):
        """Regression: TenantPermissionMixin eclipses @action permission_classes,
        so reorder MUST do a manual IsTenantEditor check."""
        PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.viewer)
        res = self.client.post(
            self._url("reorder/"), {"items": []}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_cannot_mutate_gallery_of_soft_deleted_block(self):
        """Plan §5: after the block is soft-deleted, gallery images are
        not reachable via the nested endpoints — even with the role that
        would normally be allowed."""
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.gallery.soft_delete()
        # admin has the role for every action; if we still get 404, the
        # gate is the soft-delete filter, not a role mismatch.
        self.login(self.admin)
        res = self.client.get(self._url())
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        res = self.client.get(self._url(f"{img.id}/"))
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        res = self.client.patch(self._url(f"{img.id}/"), {"order": 5}, format="json")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        res = self.client.delete(self._url(f"{img.id}/"))
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        res = self.client.post(
            self._url("reorder/"),
            {"items": [{"id": str(img.id), "order": 0}]}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_unique_cover_per_block_constraint(self):
        """DB-level safety net: trying to insert a second cover row fails."""
        from django.db import IntegrityError, transaction
        PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg",
            order=0, is_cover=True,
        )
        with self.assertRaises(IntegrityError), transaction.atomic():
            PageBlockGalleryImage.objects.create(
                block=self.gallery, external_url="https://x/b.jpg",
                order=1, is_cover=True,
            )

    def test_cover_race_returns_400_not_500(self):
        """If a concurrent insert hits unique_cover_per_block, the
        viewset must translate IntegrityError into a 400 ValidationError
        instead of crashing with 500."""
        # Pre-create a cover so the second POST races with the constraint
        # rather than the demote-then-insert pattern.
        PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/seed.jpg",
            order=0, is_cover=True,
        )
        # Patch _demote_other_covers to NO-OP so the constraint fires.
        from unittest.mock import patch
        from api.viewsets import PageBlockGalleryImageViewSet
        with patch.object(
            PageBlockGalleryImageViewSet, "_demote_other_covers",
            staticmethod(lambda block, keep_id=None: None),
        ):
            self.login(self.editor)
            res = self.client.post(
                self._url(),
                {"external_url": "https://example.com/b.jpg", "is_cover": True},
                format="json",
            )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("is_cover", res.data)

    def test_reorder_rejects_invalid_id(self):
        self.login(self.editor)
        res = self.client.post(
            self._url("reorder/"),
            {"items": [{"id": "not-a-uuid", "order": 0}]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reorder_rejects_non_integer_order(self):
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        res = self.client.post(
            self._url("reorder/"),
            {"items": [{"id": str(img.id), "order": "abc"}]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reorder_rejects_int4_overflow(self):
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        res = self.client.post(
            self._url("reorder/"),
            {"items": [{"id": str(img.id), "order": 99_999_999_999}]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reorder_rejects_infinity(self):
        """`json.loads('{"order": Infinity}')` yields float('inf'); int(inf)
        raises OverflowError. Must be caught."""
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        # Submit Infinity as a literal in raw JSON body.
        res = self.client.post(
            self._url("reorder/"),
            data=f'{{"items":[{{"id":"{img.id}","order":Infinity}}]}}',
            content_type="application/json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_reorder_handles_top_level_list_body(self):
        """`POST [{id,order}]` (no items wrapper) should validate without
        crashing — request.data is a list and `.get` would AttributeError."""
        img = PageBlockGalleryImage.objects.create(
            block=self.gallery, external_url="https://x/a.jpg", order=0,
        )
        self.login(self.editor)
        res = self.client.post(
            self._url("reorder/"),
            [{"id": str(img.id), "order": 3}],
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        img.refresh_from_db()
        self.assertEqual(img.order, 3)

    def test_reorder_cross_workspace_viewer_forbidden(self):
        """User is editor on this workspace but should still fail object-level
        editor check if they're only viewer on the target block's workspace."""
        from tenants.models import Tenant, WorkspaceMembership
        # Build a sibling workspace in the same tenant.
        other_workspace = self.tenant.tenants_workspace_set.create(
            name="Other", default_locale="es", supported_locales=["es"],
        )
        # editor is admin on `self.workspace` (via fixtures) but a fresh user
        # is editor on `self.workspace` only. Create a user that is editor on
        # workspace A (self.workspace, active) and viewer on workspace B
        # (other_workspace) — the block lives in B.
        cross_user = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="cross_editor", password="test", tenant=self.tenant,
        )
        WorkspaceMembership.objects.create(
            user=cross_user, workspace=other_workspace, role="viewer",
        )
        other_page = Page.objects.create(workspace=other_workspace)
        other_block = PageBlock.objects.create(
            page=other_page, block_type="gallery", order=0,
        )
        other_image = PageBlockGalleryImage.objects.create(
            block=other_block, external_url="https://example.com/x.jpg", order=0,
        )
        self.login(cross_user)
        res = self.client.post(
            f"/api/pages/{other_page.id}/blocks/{other_block.id}/gallery-images/reorder/",
            {"items": [{"id": str(other_image.id), "order": 1}]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN, res.content)

    def test_external_url_rejects_ftp(self):
        """external_url is rendered into <img src> + <a href>; ftp(s) has no
        legitimate use and could be used to probe internal endpoints."""
        self.login(self.editor)
        res = self.client.post(
            self._url(),
            {"external_url": "ftp://internal.example.com/secret.jpg"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_multi_file_upload_rejected(self):
        """Sending two files under the same `image` field must 400 — Django
        would otherwise spool all of them to disk and only validate the last."""
        from django.core.files.uploadedfile import SimpleUploadedFile
        self.login(self.editor)
        res = self.client.post(
            self._url(),
            {"image": [_png_upload("a.png"), _png_upload("b.png")]},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_page_block_image_rejects_oversize(self):
        """Block-level hero/image uploads must enforce the same per-file cap
        as gallery images."""
        from django.core.files.uploadedfile import SimpleUploadedFile
        hero = PageBlock.objects.create(
            page=self.page, block_type="hero", order=3,
        )
        oversize = SimpleUploadedFile(
            "big.png", b"x" * (10 * 1024 * 1024 + 1), content_type="image/png",
        )
        self.login(self.editor)
        res = self.client.patch(
            f"/api/pages/{self.page.id}/blocks/{hero.id}/",
            {"image": oversize}, format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("image", res.data)

    def test_page_block_image_rejects_multi_file(self):
        """Block-level multipart with two files under `image` → 400."""
        hero = PageBlock.objects.create(
            page=self.page, block_type="hero", order=3,
        )
        self.login(self.editor)
        res = self.client.patch(
            f"/api/pages/{self.page.id}/blocks/{hero.id}/",
            {"image": [_png_upload("a.png"), _png_upload("b.png")]},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)

    def test_upload_rejects_oversize_image(self):
        # Create a fake "image" larger than the 10 MB cap. The serializer
        # short-circuits on size BEFORE Pillow tries to decode, so we can
        # pass random bytes here.
        from django.core.files.uploadedfile import SimpleUploadedFile
        oversize = SimpleUploadedFile(
            "big.png", b"x" * (10 * 1024 * 1024 + 1), content_type="image/png",
        )
        self.login(self.editor)
        res = self.client.post(
            self._url(), {"image": oversize}, format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("image", res.data)
