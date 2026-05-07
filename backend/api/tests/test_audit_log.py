from django.test import TestCase
from rest_framework.test import APIClient

from blog.models import Post, PostCategory, PostCategoryTranslation, PostTranslation
from core.audit import log_action
from core.models import AuditLog
from core.tests.factories import create_user_with_membership
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from services.models import Service, ServiceTranslation
from tenants.models import Tenant


class AuditLogTestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.workspace.default_locale = "es"
        self.workspace.supported_locales = ["es", "en"]
        self.workspace.save()
        self.admin = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="x", tenant=self.tenant,
        )
        self.editor = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="editor", password="x", tenant=self.tenant,
        )
        self.viewer = create_user_with_membership(
            workspace=self.workspace, role="viewer",
            username="viewer", password="x", tenant=self.tenant,
        )

    def login(self, user):
        self.client.force_login(user)


class LogActionHelperTests(AuditLogTestBase):
    def test_log_action_writes_row(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        log_action(user=self.admin, action="create", instance=page)
        row = AuditLog.objects.get()
        self.assertEqual(row.action, "create")
        self.assertEqual(row.model_name, "Page")
        self.assertEqual(row.object_id, str(page.pk))
        self.assertEqual(row.user, self.admin)
        self.assertEqual(row.workspace, self.workspace)
        self.assertEqual(row.metadata, {})

    def test_anonymous_user_stored_as_null(self):
        from django.contrib.auth.models import AnonymousUser
        page = Page.objects.create(workspace=self.workspace, status="active")
        log_action(user=AnonymousUser(), action="create", instance=page)
        row = AuditLog.objects.get()
        self.assertIsNone(row.user)


class PageAuditTests(AuditLogTestBase):
    def setUp(self):
        super().setUp()
        self.login(self.admin)

    def test_create_logs(self):
        res = self.client.post("/api/pages/", {"status": "draft", "type": "page"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        log = AuditLog.objects.filter(model_name="Page", action="create").get()
        self.assertEqual(log.user, self.admin)

    def test_update_logs_changed_fields(self):
        page = Page.objects.create(workspace=self.workspace, status="draft")
        res = self.client.patch(f"/api/pages/{page.id}/", {"status": "active"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        log = AuditLog.objects.filter(model_name="Page", action="update").get()
        self.assertIn("status", log.metadata["changed_fields"])

    def test_delete_logs_soft_delete(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        res = self.client.delete(f"/api/pages/{page.id}/")
        self.assertEqual(res.status_code, 204)
        self.assertEqual(AuditLog.objects.filter(model_name="Page", action="delete").count(), 1)

    def test_restore_logs(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        page.soft_delete()
        res = self.client.post(f"/api/pages/{page.id}/restore/")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(AuditLog.objects.filter(model_name="Page", action="restore").count(), 1)

    def test_permanent_logs_when_successful(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        page.soft_delete()
        res = self.client.delete(f"/api/pages/{page.id}/permanent/")
        self.assertEqual(res.status_code, 204)
        self.assertEqual(AuditLog.objects.filter(model_name="Page", action="permanent_delete").count(), 1)

    def test_permanent_blocked_does_not_log(self):
        # Build a Page with a service that blocks permanent delete.
        from services.models import Service
        service = Service.objects.create(workspace=self.workspace, status="active")
        page = Page.objects.create(workspace=self.workspace, status="active")
        # Make page a child reference target via children relation
        child = Page.objects.create(workspace=self.workspace, status="active", parent=page)
        page.soft_delete()
        # children blocker → 409
        AuditLog.objects.all().delete()  # reset post-fixture noise
        res = self.client.delete(f"/api/pages/{page.id}/permanent/")
        self.assertEqual(res.status_code, 409)
        self.assertEqual(AuditLog.objects.filter(action="permanent_delete").count(), 0)

    def test_4xx_does_not_log(self):
        # Update non-existent page
        AuditLog.objects.all().delete()
        res = self.client.patch("/api/pages/00000000-0000-0000-0000-000000000000/",
                                {"status": "active"}, format="json")
        self.assertEqual(res.status_code, 404)
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_translate_logs_single_entry_with_metadata(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio",
        )
        block = PageBlock.objects.create(page=page, block_type="text", order=0)
        PageBlockTranslation.objects.create(block=block, locale="es", content={"body": "Hola"})

        AuditLog.objects.all().delete()
        res = self.client.post(
            f"/api/pages/{page.id}/translate/",
            {"locale": "en", "skip_translation": True}, format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        # Exactly one translate entry, on the parent Page
        translate_logs = AuditLog.objects.filter(action="translate")
        self.assertEqual(translate_logs.count(), 1)
        log = translate_logs.get()
        self.assertEqual(log.model_name, "Page")
        self.assertEqual(log.metadata["target_locale"], "en")
        self.assertEqual(log.metadata["source_locale"], "es")
        self.assertEqual(log.metadata["via"], "skip")
        self.assertEqual(log.metadata["blocks_translated"], 1)
        # Child translation row creates do NOT log
        self.assertEqual(
            AuditLog.objects.filter(model_name="PageTranslation", action="create").count(), 0,
        )

    def test_translate_409_does_not_log(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio",
        )
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="en",
            slug="home", title="Home",
        )
        AuditLog.objects.all().delete()
        res = self.client.post(
            f"/api/pages/{page.id}/translate/",
            {"locale": "en", "skip_translation": True}, format="json",
        )
        self.assertEqual(res.status_code, 409)
        self.assertEqual(AuditLog.objects.filter(action="translate").count(), 0)


class PageTranslationAuditTests(AuditLogTestBase):
    def setUp(self):
        super().setUp()
        self.login(self.admin)
        self.page = Page.objects.create(workspace=self.workspace, status="active")

    def test_create_logs(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/translations/",
            {"locale": "en", "title": "Home"}, format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(
            AuditLog.objects.filter(model_name="PageTranslation", action="create").count(), 1,
        )

    def test_update_logs(self):
        tr = PageTranslation.objects.create(
            page=self.page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio",
        )
        AuditLog.objects.all().delete()
        res = self.client.patch(
            f"/api/pages/{self.page.id}/translations/{tr.locale}/",
            {"title": "Nuevo"}, format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        log = AuditLog.objects.filter(model_name="PageTranslation", action="update").get()
        self.assertIn("title", log.metadata["changed_fields"])


class ServiceAuditTests(AuditLogTestBase):
    def setUp(self):
        super().setUp()
        self.login(self.admin)

    def test_create_update_delete_restore_permanent(self):
        res = self.client.post("/api/services/", {"status": "draft", "duration_minutes": 30}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        service_id = res.data["id"]

        self.client.patch(f"/api/services/{service_id}/", {"status": "active"}, format="json")
        self.client.delete(f"/api/services/{service_id}/")
        self.client.post(f"/api/services/{service_id}/restore/")
        self.client.delete(f"/api/services/{service_id}/")
        self.client.delete(f"/api/services/{service_id}/permanent/")

        actions = list(
            AuditLog.objects.filter(model_name="Service")
            .order_by("timestamp").values_list("action", flat=True)
        )
        self.assertEqual(actions, ["create", "update", "delete", "restore", "delete", "permanent_delete"])

    def test_translate_logs(self):
        service = Service.objects.create(workspace=self.workspace, status="active", duration_minutes=30)
        ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es", slug="corte", name="Corte",
        )
        AuditLog.objects.all().delete()
        res = self.client.post(
            f"/api/services/{service.id}/translate/",
            {"locale": "en", "skip_translation": True}, format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        log = AuditLog.objects.filter(action="translate", model_name="Service").get()
        self.assertEqual(log.metadata["target_locale"], "en")
        self.assertEqual(log.metadata["via"], "skip")


class PostAuditTests(AuditLogTestBase):
    def setUp(self):
        super().setUp()
        self.login(self.admin)
        self.category = PostCategory.objects.create(workspace=self.workspace)

    def test_post_create_update_delete(self):
        res = self.client.post(
            "/api/blog/posts/", {"status": "draft", "category": str(self.category.id)},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        post_id = res.data["id"]
        self.client.patch(f"/api/blog/posts/{post_id}/", {"status": "published"}, format="json")
        self.client.delete(f"/api/blog/posts/{post_id}/")
        actions = list(
            AuditLog.objects.filter(model_name="Post")
            .order_by("timestamp").values_list("action", flat=True)
        )
        self.assertEqual(actions, ["create", "update", "delete"])

    def test_post_category_create_logs(self):
        AuditLog.objects.all().delete()
        res = self.client.post("/api/blog/categories/", {}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(
            AuditLog.objects.filter(model_name="PostCategory", action="create").count(), 1,
        )


class PageBlockAuditTests(AuditLogTestBase):
    def setUp(self):
        super().setUp()
        self.login(self.admin)
        self.page = Page.objects.create(workspace=self.workspace, status="active")

    def test_block_create_update_delete(self):
        res = self.client.post(
            f"/api/pages/{self.page.id}/blocks/",
            {"block_type": "text", "order": 0}, format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        block_id = res.data["id"]
        self.client.patch(
            f"/api/pages/{self.page.id}/blocks/{block_id}/",
            {"order": 1}, format="json",
        )
        self.client.delete(f"/api/pages/{self.page.id}/blocks/{block_id}/")
        actions = list(
            AuditLog.objects.filter(model_name="PageBlock")
            .order_by("timestamp").values_list("action", flat=True)
        )
        self.assertEqual(actions, ["create", "update", "delete"])


class AuditLogEndpointTests(AuditLogTestBase):
    def test_admin_can_list(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        log_action(user=self.admin, action="create", instance=page)
        self.login(self.admin)
        res = self.client.get("/api/audit-log/")
        self.assertEqual(res.status_code, 200)
        results = res.data.get("results", res.data)
        self.assertGreaterEqual(len(results), 1)

    def test_non_admin_forbidden(self):
        self.login(self.editor)
        res = self.client.get("/api/audit-log/")
        self.assertEqual(res.status_code, 403)

    def test_filters(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        service = Service.objects.create(workspace=self.workspace, status="active", duration_minutes=30)
        log_action(user=self.admin, action="create", instance=page)
        log_action(user=self.admin, action="update", instance=service)
        self.login(self.admin)
        res = self.client.get("/api/audit-log/?model_name=Page")
        results = res.data.get("results", res.data)
        self.assertTrue(all(r["model_name"] == "Page" for r in results))

    def test_workspace_isolation(self):
        # Create another workspace + user; logs in workspace A should not be
        # visible from workspace B's admin.
        page = Page.objects.create(workspace=self.workspace, status="active")
        log_action(user=self.admin, action="create", instance=page)

        other_tenant = Tenant.objects.create(name="Other")
        other_workspace = other_tenant.tenants_workspace_set.first()
        other_admin = create_user_with_membership(
            workspace=other_workspace, role="admin",
            username="other", password="x", tenant=other_tenant,
        )
        self.login(other_admin)
        res = self.client.get("/api/audit-log/")
        self.assertEqual(res.status_code, 200)
        results = res.data.get("results", res.data)
        self.assertEqual(len(results), 0)


class AuditLogRelatedToTests(AuditLogTestBase):
    """`?related_to=Page:<id>` expands the filter to descendants."""

    def setUp(self):
        super().setUp()
        self.login(self.admin)

    def test_related_to_page_includes_translations_and_blocks(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        tr = PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es", slug="inicio", title="Inicio",
        )
        block = PageBlock.objects.create(page=page, block_type="text", order=0)
        block_tr = PageBlockTranslation.objects.create(block=block, locale="es", content={"body": "Hola"})

        # Unrelated audit row that must not show up
        other_page = Page.objects.create(workspace=self.workspace, status="active")

        log_action(user=self.admin, action="create", instance=page)
        log_action(user=self.admin, action="update", instance=tr)
        log_action(user=self.admin, action="create", instance=block,
                   workspace=self.workspace)
        log_action(user=self.admin, action="update", instance=block_tr,
                   workspace=self.workspace)
        log_action(user=self.admin, action="create", instance=other_page)

        res = self.client.get(f"/api/audit-log/?related_to=Page:{page.id}")
        self.assertEqual(res.status_code, 200)
        results = res.data.get("results", res.data)
        models = {r["model_name"] for r in results}
        self.assertEqual(
            models,
            {"Page", "PageTranslation", "PageBlock", "PageBlockTranslation"},
        )
        # The unrelated other_page entry is excluded
        ids = {r["object_id"] for r in results}
        self.assertNotIn(str(other_page.id), ids)

    def test_related_to_service_includes_translations(self):
        service = Service.objects.create(workspace=self.workspace, status="active", duration_minutes=30)
        st = ServiceTranslation.objects.create(
            service=service, workspace=self.workspace, locale="es", slug="corte", name="Corte",
        )
        log_action(user=self.admin, action="create", instance=service)
        log_action(user=self.admin, action="update", instance=st)

        res = self.client.get(f"/api/audit-log/?related_to=Service:{service.id}")
        results = res.data.get("results", res.data)
        models = {r["model_name"] for r in results}
        self.assertEqual(models, {"Service", "ServiceTranslation"})

    def test_related_to_unknown_model_falls_back_to_exact(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        log_action(user=self.admin, action="create", instance=page)

        res = self.client.get(f"/api/audit-log/?related_to=PageBlock:{page.id}")
        # No PageBlock with that id, so no matches
        results = res.data.get("results", res.data)
        self.assertEqual(len(results), 0)


class AuditLogUserSerializationTests(AuditLogTestBase):
    """The audit API exposes the actor as {id, username, email}, reading the
    user's CURRENT values (not a snapshot). UUIDs are returned as strings."""

    def setUp(self):
        super().setUp()
        page = Page.objects.create(workspace=self.workspace, status="active")
        log_action(user=self.admin, action="create", instance=page)
        self.login(self.admin)

    def _read_actor(self):
        res = self.client.get("/api/audit-log/")
        results = res.data.get("results", res.data)
        return results[0]["user"]

    def test_actor_payload_shape(self):
        actor = self._read_actor()
        self.assertIn("id", actor)
        self.assertIn("username", actor)
        self.assertIn("email", actor)

    def test_actor_id_is_uuid_string(self):
        actor = self._read_actor()
        self.assertEqual(actor["id"], str(self.admin.pk))

    def test_actor_email_reflects_current_value_not_snapshot(self):
        # Mutate email AFTER the audit row was written; the API must reflect
        # the live value, not a snapshot from action time.
        self.admin.email = "renamed-admin@example.com"
        self.admin.save(update_fields=["email"])
        actor = self._read_actor()
        self.assertEqual(actor["email"], "renamed-admin@example.com")

    def test_actor_username_falls_back_to_none_when_empty(self):
        self.admin.username = ""
        self.admin.save(update_fields=["username"])
        actor = self._read_actor()
        self.assertIsNone(actor["username"])
        # Email is still present so the SPA can fall back to it.
        self.assertTrue(actor["email"])


class AuditLogPostPurgeTests(AuditLogTestBase):
    def test_object_repr_survives_hard_delete(self):
        page = Page.objects.create(workspace=self.workspace, status="active")
        PageTranslation.objects.create(
            page=page, workspace=self.workspace, locale="es",
            slug="inicio", title="Inicio",
        )
        log_action(user=self.admin, action="delete", instance=page)
        captured_repr = AuditLog.objects.get().object_repr
        # Hard-delete the page row directly
        Page.all_objects.filter(pk=page.pk).delete()
        # Audit row still queryable, repr preserved, FK to user/workspace still works
        row = AuditLog.objects.get()
        self.assertEqual(row.object_repr, captured_repr)
        self.assertEqual(row.user, self.admin)
        self.assertEqual(row.workspace, self.workspace)
