from django.test import TestCase

from pages.models import Page, PageBlock
from tenants.models import Tenant


class PageModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_page(self):
        page = Page.objects.create(workspace=self.workspace, title="About Us")
        self.assertEqual(page.title, "About Us")
        self.assertEqual(page.slug, "about-us")
        self.assertEqual(page.status, "draft")
        self.assertIsNone(page.parent)

    def test_slug_auto_generated(self):
        page = Page.objects.create(workspace=self.workspace, title="Our Team & Values")
        self.assertEqual(page.slug, "our-team-values")

    def test_slug_not_overwritten(self):
        page = Page.objects.create(
            workspace=self.workspace, title="About", slug="custom-slug"
        )
        self.assertEqual(page.slug, "custom-slug")

    def test_str_representation(self):
        page = Page.objects.create(workspace=self.workspace, title="Contact")
        self.assertEqual(str(page), "Contact")

    def test_subtitle_optional(self):
        page = Page.objects.create(workspace=self.workspace, title="Home")
        self.assertEqual(page.subtitle, "")

    def test_subtitle_set(self):
        page = Page.objects.create(
            workspace=self.workspace, title="Home", subtitle="Welcome to our site"
        )
        self.assertEqual(page.subtitle, "Welcome to our site")

    def test_parent_child_hierarchy(self):
        parent = Page.objects.create(workspace=self.workspace, title="About Us")
        child = Page.objects.create(
            workspace=self.workspace, title="Team", parent=parent
        )
        self.assertEqual(child.parent, parent)
        self.assertEqual(parent.children.count(), 1)
        self.assertEqual(parent.children.first(), child)

    def test_multilevel_hierarchy(self):
        root = Page.objects.create(workspace=self.workspace, title="About")
        level1 = Page.objects.create(
            workspace=self.workspace, title="Team", parent=root
        )
        level2 = Page.objects.create(
            workspace=self.workspace, title="Engineering", parent=level1
        )
        level3 = Page.objects.create(
            workspace=self.workspace, title="Backend", parent=level2
        )
        self.assertEqual(level3.parent, level2)
        self.assertEqual(level2.parent, level1)
        self.assertEqual(level1.parent, root)
        self.assertIsNone(root.parent)

    def test_parent_deletion_sets_null(self):
        parent = Page.objects.create(workspace=self.workspace, title="About")
        child = Page.objects.create(
            workspace=self.workspace, title="Team", parent=parent
        )
        parent.delete()
        child.refresh_from_db()
        self.assertIsNone(child.parent)

    def test_same_slug_different_parents(self):
        about = Page.objects.create(
            workspace=self.workspace, title="About", slug="about"
        )
        services = Page.objects.create(
            workspace=self.workspace, title="Services", slug="services"
        )
        Page.objects.create(
            workspace=self.workspace, title="Team", slug="team", parent=about
        )
        team2 = Page.objects.create(
            workspace=self.workspace, title="Team", slug="team", parent=services
        )
        self.assertEqual(team2.slug, "team")

    def test_same_slug_different_workspaces(self):
        tenant2 = Tenant.objects.create(name="Other Corp")
        workspace2 = tenant2.tenants_workspace_set.first()
        Page.objects.create(workspace=self.workspace, title="About", slug="about")
        page2 = Page.objects.create(workspace=workspace2, title="About", slug="about")
        self.assertEqual(page2.slug, "about")

    def test_ordering_by_order_then_title(self):
        Page.objects.create(workspace=self.workspace, title="Zebra", order=1)
        Page.objects.create(workspace=self.workspace, title="Alpha", order=0)
        Page.objects.create(workspace=self.workspace, title="Beta", order=0)
        pages = list(
            Page.objects.filter(workspace=self.workspace).values_list("title", flat=True)
        )
        self.assertEqual(pages, ["Alpha", "Beta", "Zebra"])

    def test_meta_fields_optional(self):
        page = Page.objects.create(workspace=self.workspace, title="Home")
        self.assertEqual(page.meta_title, "")
        self.assertEqual(page.meta_description, "")

    def test_meta_fields_set(self):
        page = Page.objects.create(
            workspace=self.workspace,
            title="Home",
            meta_title="Home | Acme Corp",
            meta_description="Welcome to Acme Corp website.",
        )
        self.assertEqual(page.meta_title, "Home | Acme Corp")
        self.assertEqual(page.meta_description, "Welcome to Acme Corp website.")

    def test_default_status_is_draft(self):
        # New pages start as drafts. Editors must explicitly publish.
        page = Page.objects.create(workspace=self.workspace, title="Draft Page")
        self.assertEqual(page.status, "draft")

    def test_active_page(self):
        page = Page.objects.create(
            workspace=self.workspace, title="Published Page", status="active"
        )
        self.assertEqual(page.status, "active")


class PageBlockModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.page = Page.objects.create(workspace=self.workspace, title="About Us")

    def test_create_text_block(self):
        block = PageBlock.objects.create(
            page=self.page,
            block_type="text",
            content={"body": "<p>About us content</p>"},
            order=0,
        )
        self.assertEqual(block.block_type, "text")
        self.assertEqual(block.content["body"], "<p>About us content</p>")

    def test_create_image_block(self):
        block = PageBlock.objects.create(
            page=self.page,
            block_type="image",
            content={"alt": "Team photo", "caption": "Our team"},
            image="pages/blocks/team.jpg",
            order=1,
        )
        self.assertEqual(block.block_type, "image")
        self.assertEqual(block.content["alt"], "Team photo")
        self.assertTrue(block.image)

    def test_create_hero_block(self):
        block = PageBlock.objects.create(
            page=self.page,
            block_type="hero",
            content={"title": "Welcome", "body": "Short intro"},
            image="pages/blocks/hero.jpg",
            order=0,
        )
        self.assertEqual(block.block_type, "hero")
        self.assertEqual(block.content["title"], "Welcome")

    def test_image_optional(self):
        block = PageBlock.objects.create(
            page=self.page,
            block_type="text",
            content={"body": "No image needed"},
        )
        self.assertFalse(block.image)

    def test_content_default_empty_dict(self):
        block = PageBlock.objects.create(
            page=self.page,
            block_type="text",
        )
        self.assertEqual(block.content, {})

    def test_str_representation(self):
        block = PageBlock.objects.create(
            page=self.page,
            block_type="text",
            content={"body": "Content"},
            order=0,
        )
        self.assertEqual(str(block), "About Us - Text (0)")

    def test_ordering_by_order(self):
        PageBlock.objects.create(
            page=self.page, block_type="text", content={"body": "Second"}, order=2
        )
        PageBlock.objects.create(
            page=self.page, block_type="hero", content={"title": "First"}, order=1
        )
        blocks = list(self.page.blocks.values_list("order", flat=True))
        self.assertEqual(blocks, [1, 2])

    def test_page_deletion_cascades_blocks(self):
        PageBlock.objects.create(
            page=self.page, block_type="text", content={"body": "Content"}
        )
        PageBlock.objects.create(
            page=self.page, block_type="image", image="pages/blocks/img.jpg"
        )
        self.page.delete()
        self.assertEqual(PageBlock.objects.count(), 0)

    def test_multiple_blocks_per_page(self):
        PageBlock.objects.create(
            page=self.page, block_type="hero", content={"title": "Welcome"}, order=0
        )
        PageBlock.objects.create(
            page=self.page, block_type="text", content={"body": "Intro"}, order=1
        )
        PageBlock.objects.create(
            page=self.page, block_type="image", image="pages/blocks/img.jpg", order=2
        )
        self.assertEqual(self.page.blocks.count(), 3)

    def test_blocks_related_name(self):
        PageBlock.objects.create(
            page=self.page, block_type="text", content={"body": "Test"}, order=0
        )
        self.assertEqual(self.page.blocks.count(), 1)

    def test_gallery_block_type(self):
        block = PageBlock.objects.create(
            page=self.page,
            block_type="gallery",
            content={"images": ["/media/1.jpg", "/media/2.jpg"]},
            order=0,
        )
        self.assertEqual(block.block_type, "gallery")
        self.assertEqual(len(block.content["images"]), 2)
