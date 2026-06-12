"""Media file cleanup tests — signal layer (core/files.py) and the
purge_orphan_media janitor (ticket 86ca8a8rk).

on_commit callbacks never run inside Django's test transactions, so the
TestCase-based assertions go through captureOnCommitCallbacks; the
AutocommitCleanupTest class uses TransactionTestCase to exercise the REAL
production path (no ATOMIC_REQUESTS → autocommit).

Each class gets its OWN media dir: DiscoverRunner reorders the suite
(all TestCases before any TransactionTestCase, across modules), so a shared
module dir + tearDownModule would be rmtree'd before the autocommit class
runs. Per-class dirs are also --parallel-safe: a class runs in exactly one
worker, and each worker resolves its own module-level constant (re-imported
under spawn, inherited under fork) — non-owning workers may leak an empty
tmpdir, which is acceptable.
"""
import os
import shutil
import tempfile
import time
from io import StringIO
from unittest import mock

from django.core.files.base import ContentFile
from django.core.management import CommandError, call_command
from django.db import IntegrityError, transaction
from django.test import TestCase, TransactionTestCase, override_settings

from core.files import _PENDING_ATTR

from pages.models import Page, PageBlock, PageBlockGalleryImage
from products.models import Product, ProductImage
from services.models import Service
from tenants.models import Tenant

TEMP_MEDIA_SIGNALS = tempfile.mkdtemp(prefix="botlya-test-media-signals-")
TEMP_MEDIA_AUTOCOMMIT = tempfile.mkdtemp(prefix="botlya-test-media-autocommit-")
TEMP_MEDIA_JANITOR = tempfile.mkdtemp(prefix="botlya-test-media-janitor-")


class MediaDirMixin:
    """Per-class media dir cleanup — each class owns `media_root`."""
    media_root = ""

    @classmethod
    def setUpClass(cls):
        # Register BEFORE super(): doClassCleanups runs even when the base
        # setUpClass fails, but only for already-registered cleanups.
        cls.addClassCleanup(shutil.rmtree, cls.media_root, ignore_errors=True)
        super().setUpClass()

    def _exists(self, name):
        return os.path.exists(os.path.join(self.media_root, name))

    def _product_image(self):
        product = Product.objects.create(workspace=self.workspace, price=1)
        return ProductImage.objects.create(
            product=product, image=ContentFile(b"x", name="img.jpg"),
        )


@override_settings(MEDIA_ROOT=TEMP_MEDIA_SIGNALS)
class FileCleanupSignalTest(MediaDirMixin, TestCase):
    media_root = TEMP_MEDIA_SIGNALS

    def setUp(self):
        self.tenant = Tenant.objects.create(name="Tenant A")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_hard_delete_removes_file_on_commit(self):
        img = self._product_image()
        name = img.image.name
        self.assertTrue(self._exists(name))
        with self.captureOnCommitCallbacks(execute=True):
            img.delete()
        self.assertFalse(self._exists(name))

    def test_rollback_keeps_file(self):
        """THE critical guarantee: a rolled-back delete must leave the file —
        otherwise a live row would point to a dead file."""
        img = self._product_image()
        pk = img.pk  # Model.delete() nulls instance.pk — keep the real one
        name = img.image.name
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            try:
                with transaction.atomic():
                    img.delete()
                    raise RuntimeError("boom — roll it back")
            except RuntimeError:
                pass
        self.assertEqual(callbacks, [])  # nothing survived the rollback
        self.assertTrue(self._exists(name))
        self.assertTrue(ProductImage.objects.filter(pk=pk).exists())

    def test_replacement_deletes_old_file_keeps_new(self):
        img = self._product_image()
        old_name = img.image.name
        with self.captureOnCommitCallbacks(execute=True):
            img.image = ContentFile(b"y", name="img2.jpg")
            img.save()
        new_name = img.image.name
        self.assertNotEqual(old_name, new_name)
        self.assertFalse(self._exists(old_name))
        self.assertTrue(self._exists(new_name))

    def test_clear_field_deletes_file(self):
        page = Page.objects.create(workspace=self.workspace)
        block = PageBlock.objects.create(
            page=page, block_type="image",
            image=ContentFile(b"x", name="b.jpg"),
        )
        name = block.image.name
        with self.captureOnCommitCallbacks(execute=True):
            # Mirrors the clear_image action's exact save signature.
            block.image = ""
            block.save(update_fields=["image"])
        self.assertFalse(self._exists(name))

    def test_soft_delete_and_restore_keep_file(self):
        service = Service.objects.create(
            workspace=self.workspace, price=1,
            hero_image=ContentFile(b"x", name="hero.jpg"),
        )
        name = service.hero_image.name
        with self.captureOnCommitCallbacks(execute=True):
            service.soft_delete()
        self.assertTrue(self._exists(name))
        with self.captureOnCommitCallbacks(execute=True):
            service.restore()
        self.assertTrue(self._exists(name))

    def test_page_hard_delete_cascades_to_block_and_gallery_files(self):
        page = Page.objects.create(workspace=self.workspace)
        img_block = PageBlock.objects.create(
            page=page, block_type="image",
            image=ContentFile(b"a", name="a.jpg"),
        )
        gallery_block = PageBlock.objects.create(page=page, block_type="gallery")
        gallery_img = PageBlockGalleryImage.objects.create(
            block=gallery_block, image=ContentFile(b"b", name="b.jpg"),
        )
        names = [img_block.image.name, gallery_img.image.name]
        with self.captureOnCommitCallbacks(execute=True):
            page.delete()  # hard delete — the collector cascades + fires signals
        for name in names:
            self.assertFalse(self._exists(name), name)

    def test_purge_deleted_command_removes_files(self):
        img = self._product_image()
        name = img.image.name
        img.product.soft_delete()
        with self.captureOnCommitCallbacks(execute=True):
            call_command("purge_deleted", "--product-days", "0", stdout=StringIO())
        self.assertFalse(Product.all_objects.filter(pk=img.product_id).exists())
        self.assertFalse(self._exists(name))

    def test_storage_failure_is_logged_not_raised(self):
        img = self._product_image()
        name = img.image.name
        storage = ProductImage._meta.get_field("image").storage
        with mock.patch.object(storage, "delete", side_effect=OSError("disk gone")):
            with self.assertLogs("core.files", level="WARNING"):
                with self.captureOnCommitCallbacks(execute=True):
                    img.delete()
        # Row gone, file orphaned (the janitor's job now) — but no exception.
        self.assertFalse(ProductImage.objects.filter(pk=img.pk).exists())
        self.assertTrue(self._exists(name))


@override_settings(MEDIA_ROOT=TEMP_MEDIA_AUTOCOMMIT)
class AutocommitCleanupTest(MediaDirMixin, TransactionTestCase):
    """The PRODUCTION path: this project has no ATOMIC_REQUESTS, so views run
    in autocommit where `transaction.on_commit` executes immediately. The
    pre_save/post_save split must still order the deletion AFTER the UPDATE —
    a pre_save-scheduled delete would unlink the old file before the UPDATE
    even runs (live row → dead file on a failing UPDATE)."""

    media_root = TEMP_MEDIA_AUTOCOMMIT

    def setUp(self):
        self.tenant = Tenant.objects.create(name="Tenant A")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_autocommit_replacement_deletes_old_keeps_new(self):
        img = self._product_image()
        old_name = img.image.name
        img.image = ContentFile(b"y", name="img2.jpg")
        img.save()  # autocommit: on_commit runs inline, post-UPDATE
        self.assertFalse(self._exists(old_name))
        self.assertTrue(self._exists(img.image.name))

    def test_autocommit_hard_delete_removes_file(self):
        img = self._product_image()
        name = img.image.name
        img.delete()
        self.assertFalse(self._exists(name))

    def test_failing_update_keeps_old_file(self):
        """A REAL failing UPDATE (PostgreSQL CHECK constraint on the
        PositiveIntegerField rejects -1 at the database) must never delete
        the old file — scheduling from post_save means a failing UPDATE
        never reaches the schedule. (The NEW file written by FileField's
        pre_save remains orphaned on disk — janitor territory, expected.)"""
        img = self._product_image()
        old_name = img.image.name
        img.image = ContentFile(b"y", name="img2.jpg")
        img.order = -1  # violates the DB CHECK constraint → UPDATE raises
        with self.assertRaises(IntegrityError):
            img.save()
        self.assertTrue(self._exists(old_name))

    def test_stale_stash_from_failed_save_never_deletes_live_file(self):
        """Regression (review round 2): a stash left by a FAILED save must
        not survive into a later save — the pre_save receiver clears it
        unconditionally before re-detecting. Without the clear, the second
        save's post_save would consume the stale stash and delete the file
        the live row still references."""
        img = self._product_image()
        old_name = img.image.name
        # Failed save: stash gets written, post_save never fires.
        img.image = ContentFile(b"y", name="img2.jpg")
        img.order = -1
        with self.assertRaises(IntegrityError):
            img.save()
        # Precondition: the failed save DID leave a stash behind — without
        # this the test could pass vacuously if detection itself broke.
        self.assertIn("image", img.__dict__.get(_PENDING_ATTR) or {})
        # Recover the instance and perform an unrelated save.
        img.refresh_from_db()
        self.assertEqual(img.image.name, old_name)
        img.alt_text = "still here"
        img.save(update_fields=["alt_text"])
        # The live row's file must have survived the whole dance.
        self.assertTrue(self._exists(old_name))


@override_settings(MEDIA_ROOT=TEMP_MEDIA_JANITOR)
class PurgeOrphanMediaTest(MediaDirMixin, TestCase):
    media_root = TEMP_MEDIA_JANITOR

    def setUp(self):
        self.tenant = Tenant.objects.create(name="Tenant A")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def _make_orphan(self, rel_name, age_hours=48):
        path = os.path.join(self.media_root, rel_name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(b"orphan")
        old = time.time() - age_hours * 3600
        os.utime(path, (old, old))
        return path

    def test_removes_old_orphans_keeps_referenced(self):
        orphan_path = self._make_orphan("products/images/orphan.jpg")
        product = Product.objects.create(workspace=self.workspace, price=1)
        img = ProductImage.objects.create(
            product=product, image=ContentFile(b"x", name="ref.jpg"),
        )
        # Referenced by a SOFT-DELETED row → still owned, must survive.
        service = Service.objects.create(
            workspace=self.workspace, price=1,
            hero_image=ContentFile(b"h", name="hero.jpg"),
        )
        service.soft_delete()
        # Age the referenced files too — referenced wins regardless of age.
        for field_file in (img.image, service.hero_image):
            path = os.path.join(self.media_root, field_file.name)
            os.utime(path, (time.time() - 96 * 3600,) * 2)

        call_command("purge_orphan_media", stdout=StringIO())

        self.assertFalse(os.path.exists(orphan_path))
        self.assertTrue(self._exists(img.image.name))
        self.assertTrue(self._exists(service.hero_image.name))

    def test_min_age_protects_fresh_files(self):
        fresh = self._make_orphan("services/fresh.jpg", age_hours=0)
        call_command("purge_orphan_media", stdout=StringIO())  # default 24h
        self.assertTrue(os.path.exists(fresh))
        # Explicit 0 requires --force, then sweeps it.
        call_command(
            "purge_orphan_media", "--min-age-hours", "0", "--force",
            stdout=StringIO(),
        )
        self.assertFalse(os.path.exists(fresh))

    def test_min_age_zero_without_force_refused(self):
        with self.assertRaises(CommandError):
            call_command(
                "purge_orphan_media", "--min-age-hours", "0", stdout=StringIO(),
            )

    def test_negative_min_age_refused(self):
        with self.assertRaises(CommandError):
            call_command(
                "purge_orphan_media", "--min-age-hours", "-1", stdout=StringIO(),
            )

    def test_dry_run_deletes_nothing(self):
        orphan = self._make_orphan("tenants/logos/old-logo.png")
        out = StringIO()
        call_command("purge_orphan_media", "--dry-run", stdout=out)
        self.assertTrue(os.path.exists(orphan))
        self.assertIn("would delete", out.getvalue())

    def test_files_outside_known_prefixes_untouched(self):
        stray = self._make_orphan("uploads/random.bin")
        call_command(
            "purge_orphan_media", "--min-age-hours", "0", "--force",
            stdout=StringIO(),
        )
        self.assertTrue(os.path.exists(stray))

    def test_permission_error_does_not_abort_sweep(self):
        blocked = self._make_orphan("services/blocked.jpg")
        sweepable = self._make_orphan("services/sweepable.jpg")
        real_remove = os.remove

        def flaky_remove(path):
            if path == blocked:
                raise PermissionError(13, "denied", path)
            real_remove(path)

        out = StringIO()
        err = StringIO()
        with mock.patch("core.management.commands.purge_orphan_media.os.remove", flaky_remove):
            call_command("purge_orphan_media", stdout=out, stderr=err)
        # The blocked file is reported, the rest of the sweep completes.
        self.assertTrue(os.path.exists(blocked))
        self.assertFalse(os.path.exists(sweepable))
        self.assertIn("could not delete", err.getvalue())
