from django.test import TestCase

from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from tenants.models import Tenant


class PageModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def _create_with_tr(self, title="About", **extra):
        page = Page.objects.create(workspace=self.workspace, **extra)
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug=title.lower().replace(" ", "-"), title=title,
        )
        return page

    def test_create_page_with_translation(self):
        page = self._create_with_tr("About Us")
        tr = page.translations.get(locale="es")
        self.assertEqual(tr.title, "About Us")
        self.assertEqual(tr.slug, "about-us")
        self.assertEqual(page.status, "draft")
        self.assertIsNone(page.parent)

    def test_str_pulls_from_first_translation(self):
        page = self._create_with_tr("Contact")
        self.assertEqual(str(page), "Contact")

    def test_parent_child_hierarchy(self):
        parent = self._create_with_tr("About Us")
        child = Page.objects.create(workspace=self.workspace, parent=parent)
        PageTranslation.objects.create(
            page=child, workspace=self.workspace, locale="es",
            slug="team", title="Team",
        )
        self.assertEqual(child.parent, parent)
        self.assertEqual(parent.children.count(), 1)

    def test_parent_deletion_sets_null(self):
        parent = self._create_with_tr("About")
        child = Page.objects.create(workspace=self.workspace, parent=parent)
        PageTranslation.objects.create(
            page=child, workspace=self.workspace, locale="es",
            slug="team", title="Team",
        )
        parent.delete()
        child.refresh_from_db()
        self.assertIsNone(child.parent)

    def test_default_status_is_draft(self):
        page = self._create_with_tr("Draft Page")
        self.assertEqual(page.status, "draft")

    def test_translation_unique_per_locale(self):
        page = self._create_with_tr("Home")
        from django.db import IntegrityError
        with self.assertRaises(IntegrityError):
            PageTranslation.objects.create(
                page=page, workspace=self.workspace, locale="es",
                slug="home-2", title="Home 2",
            )


class PageBlockModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.page = Page.objects.create(workspace=self.workspace)
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="about", title="About Us",
        )

    def test_create_block_with_translation(self):
        block = PageBlock.objects.create(
            page=self.page, block_type="text", order=0,
        )
        PageBlockTranslation.objects.create(
            block=block, locale="es", content={"body": "<p>hi</p>"},
        )
        self.assertEqual(block.translations.count(), 1)
        self.assertEqual(block.translations.first().content["body"], "<p>hi</p>")

    def test_disabled_locales_empty_means_all_enabled(self):
        block = PageBlock.objects.create(page=self.page, block_type="text")
        self.assertTrue(block.is_enabled_for_locale("es"))
        self.assertTrue(block.is_enabled_for_locale("en"))

    def test_disabled_locales_excludes_listed(self):
        block = PageBlock.objects.create(
            page=self.page, block_type="text", disabled_locales=["en"],
        )
        self.assertTrue(block.is_enabled_for_locale("es"))
        self.assertFalse(block.is_enabled_for_locale("en"))

    def test_ordering_by_order(self):
        PageBlock.objects.create(page=self.page, block_type="text", order=2)
        PageBlock.objects.create(page=self.page, block_type="hero", order=1)
        blocks = list(self.page.blocks.values_list("order", flat=True))
        self.assertEqual(blocks, [1, 2])

    def test_page_deletion_cascades_blocks(self):
        PageBlock.objects.create(page=self.page, block_type="text")
        PageBlock.objects.create(page=self.page, block_type="image")
        self.page.delete()
        self.assertEqual(PageBlock.objects.count(), 0)
