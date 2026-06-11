from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from core.tests.factories import create_user_with_membership
from tenants.models import Tenant, TenantMembership, Workspace, WorkspaceMembership


def _set_owner(user, tenant, value=True):
    """Toggle TenantMembership.is_owner — the post 86c9qg28d replacement
    for the old `user.is_tenant_owner = X; user.save()` pattern."""
    TenantMembership.objects.filter(user=user, tenant=tenant).update(is_owner=value)


class WorkspaceAPITestBase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a1 = self.tenant_a.tenants_workspace_set.first()
        self.workspace_a2 = Workspace.objects.create(
            tenant=self.tenant_a, name="Second"
        )
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()

        # user_a is a member of BOTH workspaces in tenant A (admin in both).
        self.user_a = create_user_with_membership(
            workspace=self.workspace_a1, role="admin",
            username="user_a", password="test", tenant=self.tenant_a,
        )
        WorkspaceMembership.objects.create(
            user=self.user_a, workspace=self.workspace_a2, role="admin"
        )
        self.user_b = create_user_with_membership(
            workspace=self.workspace_b, role="admin",
            username="user_b", password="test", tenant=self.tenant_b,
        )
        self.user_no_tenant = User.objects.create_user(
            username="loner", password="test"
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class WorkspaceListTests(WorkspaceAPITestBase):
    def test_anonymous_cannot_list(self):
        res = self.client.get("/api/workspaces/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_user_lists_only_workspaces_with_membership(self):
        self.login(self.user_a)
        res = self.client.get("/api/workspaces/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = {w["id"] for w in res.json()}
        self.assertEqual(ids, {str(self.workspace_a1.id), str(self.workspace_a2.id)})

    def test_workspace_without_membership_excluded(self):
        # user_a is NOT a member of workspace_b; workspace_b must not appear.
        self.login(self.user_a)
        res = self.client.get("/api/workspaces/")
        ids = {w["id"] for w in res.json()}
        self.assertNotIn(str(self.workspace_b.id), ids)

    def test_user_lists_only_membership_workspaces_within_same_tenant(self):
        # user_a's tenant has 2 workspaces; if we drop their membership in a2,
        # they should only see a1, even though a2 still belongs to their tenant.
        WorkspaceMembership.objects.filter(
            user=self.user_a, workspace=self.workspace_a2
        ).delete()
        self.login(self.user_a)
        res = self.client.get("/api/workspaces/")
        ids = {w["id"] for w in res.json()}
        self.assertEqual(ids, {str(self.workspace_a1.id)})

    def test_user_without_tenant_gets_empty(self):
        self.login(self.user_no_tenant)
        res = self.client.get("/api/workspaces/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.json(), [])

    def test_inactive_workspaces_excluded(self):
        self.workspace_a2.active = False
        self.workspace_a2.save()
        self.login(self.user_a)
        res = self.client.get("/api/workspaces/")
        ids = {w["id"] for w in res.json()}
        self.assertEqual(ids, {str(self.workspace_a1.id)})


class WorkspaceActivateTests(WorkspaceAPITestBase):
    def test_user_can_activate_workspace_with_membership(self):
        self.login(self.user_a)
        res = self.client.post(f"/api/workspaces/{self.workspace_a2.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        # New response shape: {workspace, user}
        self.assertIn("workspace", body)
        self.assertIn("user", body)
        self.assertEqual(body["user"]["active_workspace_id"], str(self.workspace_a2.id))
        self.user_a.refresh_from_db()
        self.assertEqual(self.user_a.active_workspace_id, self.workspace_a2.id)

    def test_user_cannot_activate_workspace_without_membership(self):
        # Drop membership in workspace_a2 first.
        WorkspaceMembership.objects.filter(
            user=self.user_a, workspace=self.workspace_a2
        ).delete()
        self.login(self.user_a)
        res = self.client.post(f"/api/workspaces/{self.workspace_a2.id}/activate/")
        # workspace_a2 is not in get_queryset for this user -> 404
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        self.user_a.refresh_from_db()
        self.assertEqual(self.user_a.active_workspace_id, self.workspace_a1.id)

    def test_user_cannot_activate_other_tenant_workspace(self):
        self.login(self.user_a)
        res = self.client.post(f"/api/workspaces/{self.workspace_b.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        self.user_a.refresh_from_db()
        self.assertEqual(self.user_a.active_workspace_id, self.workspace_a1.id)

    def test_activate_response_includes_active_role(self):
        self.login(self.user_a)
        res = self.client.post(f"/api/workspaces/{self.workspace_a2.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.json()["user"]["role"], "admin")

    def test_anonymous_cannot_activate(self):
        res = self.client.post(f"/api/workspaces/{self.workspace_a1.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_user_with_memberships_in_two_tenants_can_activate_other_tenant_workspace(self):
        """Headline path of the multi-tenant refactor: a user that holds a
        WorkspaceMembership in workspace_b (a workspace of tenant_b) can
        activate it from any starting tenant. Without the "reachable
        workspaces" union in get_queryset this returned 404."""
        # Give user_a a foothold in tenant_b via a WorkspaceMembership.
        # The post_save signal on WorkspaceMembership also materializes
        # the TenantMembership in tenant_b.
        WorkspaceMembership.objects.create(
            user=self.user_a, workspace=self.workspace_b, role="editor",
        )
        self.login(self.user_a)
        # user_a's active workspace is still in tenant_a — we're testing
        # the cross-tenant hop.
        self.assertEqual(self.user_a.active_workspace_id, self.workspace_a1.id)

        res = self.client.post(f"/api/workspaces/{self.workspace_b.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        body = res.json()
        self.assertEqual(body["user"]["active_workspace_id"], str(self.workspace_b.id))
        # The /me payload reflects the new tenant context.
        self.assertEqual(body["user"]["tenant_id"], str(self.tenant_b.id))
        # `tenants[]` is populated with both tenants the user belongs to.
        tenant_ids = {t["id"] for t in body["user"]["tenants"]}
        self.assertEqual(tenant_ids, {str(self.tenant_a.id), str(self.tenant_b.id)})

    def test_activate_returns_2fa_setup_when_target_tenant_requires_2fa(self):
        """Tenant.require_2fa must gate workspace activation, not just
        login. Otherwise a user in tenant A (require_2fa=True) and B
        (require_2fa=False) could log in via B (skipping 2FA) and then
        hop into A — bypassing A's policy."""
        from tenants.models import TenantMembership
        # Mark tenant_b as 2FA-required and give user_a access there.
        self.tenant_b.require_2fa = True
        self.tenant_b.save(update_fields=["require_2fa"])
        TenantMembership.objects.create(user=self.user_a, tenant=self.tenant_b)
        WorkspaceMembership.objects.create(
            user=self.user_a, workspace=self.workspace_b, role="editor",
        )
        self.login(self.user_a)
        res = self.client.post(f"/api/workspaces/{self.workspace_b.id}/activate/")
        self.assertEqual(res.status_code, status.HTTP_202_ACCEPTED, res.content)
        body = res.json()
        self.assertTrue(body.get("requires_2fa_setup"))
        # `setup_token` is intentionally NOT included on this endpoint:
        # the caller is already authenticated (IsAuthenticated permission)
        # and can enroll via /auth/me/2fa/setup/ with their session, so
        # the token would be redundant.
        self.assertNotIn("setup_token", body)
        # active_workspace must NOT have been touched yet.
        self.user_a.refresh_from_db()
        self.assertEqual(self.user_a.active_workspace_id, self.workspace_a1.id)


class WorkspaceCreateTests(WorkspaceAPITestBase):
    """Workspace creation is gated by IsTenantOwner, not by workspace admin."""

    def _make_owner(self):
        _set_owner(self.user_a, self.tenant_a, True)

    def test_tenant_owner_can_create_workspace(self):
        self._make_owner()
        self.login(self.user_a)
        res = self.client.post(
            "/api/workspaces/",
            {"name": "Third", "default_locale": "es", "supported_locales": ["es"]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        # The creator is auto-added as admin so the workspace shows up in their list
        new_id = res.json()["id"]
        self.assertTrue(
            WorkspaceMembership.objects.filter(
                user=self.user_a, workspace_id=new_id, role="admin",
            ).exists(),
        )

    def test_workspace_admin_without_owner_flag_cannot_create(self):
        # user_a is admin of workspace_a1 but is_tenant_owner=False
        self.login(self.user_a)
        res = self.client.post(
            "/api/workspaces/",
            {"name": "Third", "default_locale": "es", "supported_locales": ["es"]},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_anonymous_cannot_create(self):
        res = self.client.post(
            "/api/workspaces/", {"name": "Third"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_create_auto_assigns_tenant_from_request(self):
        # Body-supplied tenant must be ignored; server uses request.tenant.
        self._make_owner()
        self.login(self.user_a)
        res = self.client.post(
            "/api/workspaces/",
            {"name": "Third", "tenant": str(self.tenant_b.id)},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        new_id = res.json()["id"]
        new_workspace = Workspace.objects.get(id=new_id)
        self.assertEqual(new_workspace.tenant_id, self.tenant_a.id)

    def test_create_no_subscription_succeeds(self):
        # Without a Subscription, check_workspace_limit no-ops → no plan ceiling.
        self._make_owner()
        self.login(self.user_a)
        res = self.client.post(
            "/api/workspaces/", {"name": "Third"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)

    def test_create_blocked_when_plan_limit_hit(self):
        from billing.models import Plan, Subscription

        self._make_owner()
        plan = Plan.objects.create(name="Tiny", max_workspaces=2)
        Subscription.objects.create(tenant=self.tenant_a, plan=plan, status="active")
        # tenant_a already has 2 workspaces (a1 + a2) → at limit
        self.login(self.user_a)
        res = self.client.post(
            "/api/workspaces/", {"name": "Third"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIn("limit", res.json()["detail"].lower())


class WorkspacePatchPermissionTests(WorkspaceAPITestBase):
    """PATCH should accept tenant owner OR workspace admin."""

    def test_tenant_owner_without_membership_can_patch(self):
        # Drop user_a's membership in workspace_a1, then mark them as
        # is_tenant_owner. They should still be able to PATCH workspace_a1.
        WorkspaceMembership.objects.filter(
            user=self.user_a, workspace=self.workspace_a1,
        ).delete()
        _set_owner(self.user_a, self.tenant_a, True)
        # active_workspace would resolve to None (no membership) — set explicitly
        # so the middleware loads workspace_a1 as request.workspace.
        self.user_a.active_workspace = self.workspace_a1
        self.user_a.save(update_fields=["active_workspace"])
        self.login(self.user_a)
        res = self.client.patch(
            f"/api/workspaces/{self.workspace_a1.id}/",
            {"name": "Renamed by owner"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)

    def test_workspace_admin_without_owner_can_patch(self):
        self.login(self.user_a)
        res = self.client.patch(
            f"/api/workspaces/{self.workspace_a1.id}/",
            {"name": "Renamed by admin"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)

    def test_editor_cannot_patch(self):
        WorkspaceMembership.objects.filter(
            user=self.user_a, workspace=self.workspace_a1,
        ).update(role="editor")
        self.login(self.user_a)
        res = self.client.patch(
            f"/api/workspaces/{self.workspace_a1.id}/",
            {"name": "Editor try"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)


class WorkspaceSlugValidationTests(WorkspaceAPITestBase):
    """Renaming to a slug already in use within the tenant must surface the
    error under the `slug` field key, not under non_field_errors. The frontend
    edit-workspace modal reads err.slug to render the inline message."""

    def test_patch_duplicate_slug_returns_400_with_slug_field_error(self):
        self.login(self.user_a)
        # workspace_a2.slug is "second" by default; try to set workspace_a1.slug
        # to the same value within tenant_a.
        res = self.client.patch(
            f"/api/workspaces/{self.workspace_a1.id}/",
            {"slug": self.workspace_a2.slug}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("slug", res.data)
        self.assertNotIn("non_field_errors", res.data)

    def test_patch_same_slug_is_noop_not_collision(self):
        # PATCH'ing the workspace with its own slug should not be flagged as a
        # collision with itself.
        self.login(self.user_a)
        res = self.client.patch(
            f"/api/workspaces/{self.workspace_a1.id}/",
            {"slug": self.workspace_a1.slug}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)

    def test_same_slug_allowed_across_tenants(self):
        # Slug uniqueness is scoped per-tenant: workspace_b can share a slug
        # with a workspace in tenant_a.
        _set_owner(self.user_b, self.tenant_b, True)
        self.login(self.user_b)
        res = self.client.patch(
            f"/api/workspaces/{self.workspace_b.id}/",
            {"slug": self.workspace_a2.slug}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)


class WorkspaceLifecycleTests(WorkspaceAPITestBase):
    """Soft-delete + restore + permanent + trash + last-workspace guard."""

    def setUp(self):
        super().setUp()
        _set_owner(self.user_a, self.tenant_a, True)
        self.login(self.user_a)

    def test_destroy_soft_deletes_workspace(self):
        res = self.client.delete(f"/api/workspaces/{self.workspace_a2.id}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.workspace_a2.refresh_from_db()
        self.assertIsNotNone(self.workspace_a2.deleted_at)
        # Default queryset hides it
        ids = {w.id for w in Workspace.objects.filter(tenant=self.tenant_a)}
        self.assertNotIn(self.workspace_a2.id, ids)

    def test_destroy_blocks_last_active_workspace(self):
        # Soft-delete a2 first; a1 is now the last → blocked
        self.client.delete(f"/api/workspaces/{self.workspace_a2.id}/")
        res = self.client.delete(f"/api/workspaces/{self.workspace_a1.id}/")
        self.assertEqual(res.status_code, 400)
        self.assertIn("last active", res.json()["detail"].lower())

    def test_destroy_requires_tenant_owner(self):
        _set_owner(self.user_a, self.tenant_a, False)
        res = self.client.delete(f"/api/workspaces/{self.workspace_a2.id}/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_trash_lists_soft_deleted(self):
        self.client.delete(f"/api/workspaces/{self.workspace_a2.id}/")
        res = self.client.get("/api/workspaces/trash/")
        self.assertEqual(res.status_code, 200)
        ids = {w["id"] for w in res.json()}
        self.assertEqual(ids, {str(self.workspace_a2.id)})

    def test_restore_undoes_soft_delete(self):
        self.client.delete(f"/api/workspaces/{self.workspace_a2.id}/")
        res = self.client.post(f"/api/workspaces/{self.workspace_a2.id}/restore/")
        self.assertEqual(res.status_code, 200)
        self.workspace_a2.refresh_from_db()
        self.assertIsNone(self.workspace_a2.deleted_at)

    def test_permanent_hard_deletes(self):
        self.client.delete(f"/api/workspaces/{self.workspace_a2.id}/")
        res = self.client.delete(
            f"/api/workspaces/{self.workspace_a2.id}/permanent/",
        )
        self.assertEqual(res.status_code, 204)
        self.assertFalse(
            Workspace.all_objects.filter(pk=self.workspace_a2.id).exists(),
        )

    def test_permanent_requires_soft_deleted_first(self):
        # Workspace a2 is active (not soft-deleted) → 404 from permanent
        res = self.client.delete(
            f"/api/workspaces/{self.workspace_a2.id}/permanent/",
        )
        self.assertEqual(res.status_code, 404)

    def test_soft_deleted_workspace_excluded_from_plan_count(self):
        from billing.models import Plan, Subscription

        plan = Plan.objects.create(name="TinyTwo", max_workspaces=2)
        Subscription.objects.create(tenant=self.tenant_a, plan=plan, status="active")
        # Soft-delete a2 → count drops to 1 → can create one more
        self.client.delete(f"/api/workspaces/{self.workspace_a2.id}/")
        res = self.client.post("/api/workspaces/", {"name": "Replacement"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)


class WorkspaceLocaleValidationTests(WorkspaceAPITestBase):
    """supported_locales changes must keep at least one locale, keep the
    default within the supported set, and never drop a locale that holds
    content (which would orphan translation rows)."""

    def setUp(self):
        super().setUp()
        from pages.models import Page, PageTranslation

        # Default "es" (no content), "en" has content, "pt" is empty.
        self.workspace_a1.supported_locales = ["es", "en", "pt"]
        self.workspace_a1.default_locale = "es"
        self.workspace_a1.save(update_fields=["supported_locales", "default_locale"])
        self.page = Page.objects.create(workspace=self.workspace_a1)
        PageTranslation.objects.create(
            page=self.page, workspace=self.workspace_a1, locale="en", title="Hello",
        )
        self.login(self.user_a)

    def _patch(self, data):
        return self.client.patch(
            f"/api/workspaces/{self.workspace_a1.id}/", data, format="json",
        )

    def test_list_exposes_locales_with_content(self):
        res = self.client.get("/api/workspaces/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        a1 = next(w for w in res.json() if w["id"] == str(self.workspace_a1.id))
        self.assertEqual(a1["locales_with_content"], ["en"])

    def test_cannot_remove_locale_with_content(self):
        # "en" holds content → cannot be dropped.
        res = self._patch({"supported_locales": ["es", "pt"]})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("supported_locales", res.data)

    def test_can_remove_locale_without_content(self):
        # "pt" is non-default and empty → removable.
        res = self._patch({"supported_locales": ["es", "en"]})
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)

    def test_cannot_remove_last_locale(self):
        res = self._patch({"supported_locales": []})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("supported_locales", res.data)

    def test_default_must_be_within_supported(self):
        res = self._patch({"default_locale": "fr"})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("default_locale", res.data)

    def test_cannot_remove_default_even_with_reassignment(self):
        # Atomic swap: drop "es" (current default) while moving default to "en"
        # in the same request. Rejected — the default must be changed first.
        res = self._patch({"supported_locales": ["en"], "default_locale": "en"})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST, res.content)
        self.assertIn("supported_locales", res.data)

    def test_remove_default_requires_changing_default_first(self):
        # Step 1: change the default away from "es".
        res = self._patch({"default_locale": "en"})
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)
        # Step 2: now "es" is no longer the default and has no content → removable.
        res = self._patch({"supported_locales": ["en"]})
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)

    def test_can_add_locale(self):
        res = self._patch({"supported_locales": ["es", "en", "pt"]})
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.content)


class MeIncludesWorkspaceTests(WorkspaceAPITestBase):
    def test_me_returns_workspace_info(self):
        self.login(self.user_a)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertEqual(body["active_workspace_id"], str(self.workspace_a1.id))
        self.assertEqual(body["active_workspace_name"], self.workspace_a1.name)
        self.assertEqual(body["active_workspace_slug"], self.workspace_a1.slug)
        self.assertEqual(body["role"], "admin")
        self.assertFalse(body["is_tenant_owner"])

    def test_me_role_is_per_active_workspace(self):
        # Make user_a editor in a2 (was admin in a1, admin in a2 by default).
        WorkspaceMembership.objects.filter(
            user=self.user_a, workspace=self.workspace_a2
        ).update(role="editor")
        self.user_a.active_workspace = self.workspace_a2
        self.user_a.save(update_fields=["active_workspace"])
        self.login(self.user_a)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.json()["role"], "editor")

    def test_me_auto_assigns_first_membership_workspace_when_user_has_none(self):
        self.user_a.active_workspace = None
        self.user_a.save(update_fields=["active_workspace"])
        self.login(self.user_a)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertIsNotNone(body["active_workspace_id"])
        self.user_a.refresh_from_db()
        self.assertEqual(str(self.user_a.active_workspace_id), body["active_workspace_id"])

    def test_me_workspace_null_for_user_without_tenant(self):
        self.login(self.user_no_tenant)
        res = self.client.get("/api/auth/me/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertIsNone(body["active_workspace_id"])
        self.assertIsNone(body["active_workspace_name"])
        self.assertIsNone(body["role"])
