from django.core import mail
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant, TenantMembership, Workspace, WorkspaceMembership

from team.models import Invite, InviteWorkspaceRole


class _Base(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a1 = self.tenant_a.tenants_workspace_set.first()
        self.workspace_a2 = Workspace.objects.create(tenant=self.tenant_a, name="Second")

        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()

        # Owner of tenant A.
        self.owner_a = create_user_with_tenant(
            tenant=self.tenant_a, is_owner=True,
            email="owner-a@example.com", password="x",
        )

        # Workspace admin of A1 only (NOT A2).
        self.admin_a1 = create_user_with_tenant(
            tenant=self.tenant_a,
            email="admin-a1@example.com", password="x",
        )
        WorkspaceMembership.objects.create(
            user=self.admin_a1, workspace=self.workspace_a1, role="admin",
        )

        # Editor in A1.
        self.editor_a1 = create_user_with_tenant(
            tenant=self.tenant_a,
            email="editor-a1@example.com", password="x",
        )
        WorkspaceMembership.objects.create(
            user=self.editor_a1, workspace=self.workspace_a1, role="editor",
        )

        # Owner of tenant B (separate tenant).
        self.owner_b = create_user_with_tenant(
            tenant=self.tenant_b, is_owner=True,
            email="owner-b@example.com", password="x",
        )

        # Django staff loner.
        self.staff = create_user_with_tenant(
            tenant=self.tenant_a,
            email="staff@example.com", password="x", is_staff=True, is_superuser=True,
        )

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)


class MembersListPermissionsTest(_Base):
    """Defense-in-depth: verify the permission matrix for the list endpoint."""

    def test_anonymous_403(self):
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 403)

    def test_editor_cannot_list_workspace_team(self):
        self.login(self.editor_a1)
        res = self.client.get(f"/api/team/members/?workspace={self.workspace_a1.id}")
        self.assertEqual(res.status_code, 403)

    def test_editor_cannot_list_platform(self):
        self.login(self.editor_a1)
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 403)

    def test_workspace_admin_can_list_their_workspace(self):
        self.login(self.admin_a1)
        res = self.client.get(f"/api/team/members/?workspace={self.workspace_a1.id}")
        self.assertEqual(res.status_code, 200)
        emails = {m["email"] for m in res.data}
        # Admin sees themselves, editor (membership in A1), and the tenant owner (badge).
        self.assertIn("admin-a1@example.com", emails)
        self.assertIn("editor-a1@example.com", emails)
        self.assertIn("owner-a@example.com", emails)

    def test_workspace_admin_cannot_list_other_workspace(self):
        self.login(self.admin_a1)
        res = self.client.get(f"/api/team/members/?workspace={self.workspace_a2.id}")
        self.assertEqual(res.status_code, 403)

    def test_workspace_admin_cannot_list_platform_scope(self):
        self.login(self.admin_a1)
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 403)

    def test_owner_can_list_platform(self):
        self.login(self.owner_a)
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 200)
        emails = {m["email"] for m in res.data}
        self.assertEqual(
            emails,
            {"owner-a@example.com", "admin-a1@example.com", "editor-a1@example.com", "staff@example.com"},
        )

    def test_owner_cannot_see_other_tenant(self):
        self.login(self.owner_a)
        res = self.client.get(f"/api/team/members/?workspace={self.workspace_b.id}")
        self.assertEqual(res.status_code, 403)

    def test_owner_does_not_see_targets_cross_tenant_memberships(self):
        """Tenant owners legitimately see the FULL graph of their own
        tenant, but the membership response must not leak a
        multi-tenant target's rows in OTHER tenants. Closes the
        owner-scope leak found in the fourth adversarial pass."""
        from tenants.models import TenantMembership

        # editor_a1 also belongs to tenant_b's workspace_b.
        TenantMembership.objects.create(user=self.editor_a1, tenant=self.tenant_b)
        WorkspaceMembership.objects.create(
            user=self.editor_a1, workspace=self.workspace_b, role="viewer",
        )
        self.login(self.owner_a)
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 200)
        target_row = next(m for m in res.data if m["email"] == "editor-a1@example.com")
        ws_ids = {str(m["workspace_id"]) for m in target_row["memberships"]}
        self.assertNotIn(str(self.workspace_b.id), ws_ids)
        # workspace_a1 (the target's home tenant) is the only one.
        self.assertEqual(ws_ids, {str(self.workspace_a1.id)})

    def test_workspace_admin_does_not_see_targets_cross_tenant_memberships(self):
        """A workspace admin listing /team/members/?workspace=A1 must
        NOT receive the target user's WorkspaceMembership rows in
        workspaces of OTHER tenants. Post 86c9qg28d a user can hold
        memberships in multiple tenants — without scope filtering, an
        admin of A1 would see the target's full cross-tenant graph."""
        from tenants.models import TenantMembership

        # editor_a1 also belongs to tenant_b's workspace_b (cross-tenant).
        TenantMembership.objects.create(user=self.editor_a1, tenant=self.tenant_b)
        WorkspaceMembership.objects.create(
            user=self.editor_a1, workspace=self.workspace_b, role="viewer",
        )
        self.login(self.admin_a1)
        res = self.client.get(f"/api/team/members/?workspace={self.workspace_a1.id}")
        self.assertEqual(res.status_code, 200)
        target_row = next(m for m in res.data if m["email"] == "editor-a1@example.com")
        ws_ids = {str(m["workspace_id"]) for m in target_row["memberships"]}
        # workspace_b lives in tenant_b — must not appear in admin_a1's view.
        self.assertNotIn(str(self.workspace_b.id), ws_ids)
        # workspace_a1 (admin's scope) is the only one that should appear.
        self.assertEqual(ws_ids, {str(self.workspace_a1.id)})

    def test_owner_of_only_one_tenant_cannot_list_platform_of_other(self):
        """Closes the `can_view_platform_team(user)` (no tenant kwarg)
        leak: an owner of tenant_a who is only a workspace member of
        tenant_b must NOT receive the platform roster of tenant_b just
        by switching their active workspace there."""
        from tenants.models import TenantMembership

        # Promote owner_a to also be a non-owner member of tenant_b's workspace.
        TenantMembership.objects.create(user=self.owner_a, tenant=self.tenant_b)
        WorkspaceMembership.objects.create(
            user=self.owner_a, workspace=self.workspace_b, role="viewer",
        )
        self.owner_a.active_workspace = self.workspace_b
        self.owner_a.save(update_fields=["active_workspace"])
        self.login(self.owner_a)
        # Platform scope: no `?workspace=`. Must reject because owner_a
        # is NOT owner of tenant_b (only of tenant_a).
        res = self.client.get("/api/team/members/")
        self.assertEqual(res.status_code, 403, res.content)

    def test_members_list_query_count_is_constant_in_n_members(self):
        """Regression guard for the N+1 fix in `_serialize_member`. Prior
        to the prefetch + precomputed owner_ids, the per-row
        `is_owner_of` query + the broken outer prefetch made the team
        list grow O(N) queries. Compare a baseline (3 extras) vs a
        larger run (9 extras): the delta must be a fixed prefetch
        overhead, NOT linear in N."""
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        def _add_members(count, prefix):
            users = []
            for i in range(count):
                u = create_user_with_tenant(
                    tenant=self.tenant_a,
                    email=f"{prefix}-{i}@example.com", password="x",
                )
                WorkspaceMembership.objects.create(
                    user=u, workspace=self.workspace_a1, role="viewer",
                )
                users.append(u)
            return users

        baseline_extras = _add_members(3, "base")
        self.login(self.owner_a)
        with CaptureQueriesContext(connection) as ctx_a:
            res_a = self.client.get("/api/team/members/")
        self.assertEqual(res_a.status_code, 200)
        baseline_queries = len(ctx_a.captured_queries)
        # Now triple the population.
        _add_members(6, "more")
        with CaptureQueriesContext(connection) as ctx_b:
            res_b = self.client.get("/api/team/members/")
        self.assertEqual(res_b.status_code, 200)
        larger_queries = len(ctx_b.captured_queries)
        # A regression to O(N) would add ~6 queries (one per extra row);
        # the prefetch path keeps the delta near zero. Allow a tiny
        # constant slack for Django session / cache writes that vary by
        # auth backend timing.
        self.assertLessEqual(
            larger_queries - baseline_queries, 2,
            f"members_list query count is N-dependent: {baseline_queries} -> {larger_queries}",
        )
        # Sanity: the extras are present so the test wouldn't pass on
        # an accidentally-empty queryset.
        emails = {m["email"] for m in res_b.data}
        for u in baseline_extras:
            self.assertIn(u.email, emails)


class StaffWithoutActiveTenantTest(_Base):
    """A platform staff with no active_workspace (e.g. brand-new staff
    user that hasn't selected a tenant yet) must NOT be able to fan
    out a member mutation across every tenant they happen to belong
    to. The endpoint should refuse cleanly until the staff anchors
    themselves in a tenant via active_workspace or `?workspace=`."""

    def test_member_patch_refuses_when_staff_has_no_active_tenant(self):
        # The base staff user belongs to tenant_a; clear their anchor.
        from tenants.models import TenantMembership

        self.staff.active_workspace = None
        self.staff.save(update_fields=["active_workspace"])
        # Also add a second TenantMembership so resolved_tenant() falls
        # back from "the only membership" to None.
        TenantMembership.objects.create(user=self.staff, tenant=self.tenant_b)

        self.login(self.staff)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"memberships": [
                {"workspace_id": str(self.workspace_a1.id), "role": "viewer"},
            ]},
            format="json",
        )
        # Clean 400 with a specific reason, not 204 or 403-on-empty-scope.
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn("active tenant", res.data.get("detail", "").lower())

    def test_member_patch_accepts_workspace_param_when_staff_has_no_active_tenant(self):
        """Mirror of `member_delete` — staff with no `active_workspace`
        can mutate via `?workspace=<id>`. Without this, staff could
        DELETE via the param but never PATCH the same membership
        (the fix's headline parity claim)."""
        from tenants.models import TenantMembership

        self.staff.active_workspace = None
        self.staff.save(update_fields=["active_workspace"])
        # Multi-tenant staff so `resolved_tenant()` returns None.
        TenantMembership.objects.create(user=self.staff, tenant=self.tenant_b)

        self.login(self.staff)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/?workspace={self.workspace_a1.id}",
            {"memberships": [
                {"workspace_id": str(self.workspace_a1.id), "role": "viewer"},
            ]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        membership = WorkspaceMembership.objects.get(
            user=self.editor_a1, workspace=self.workspace_a1,
        )
        self.assertEqual(membership.role, "viewer")

    def test_member_delete_refuses_when_staff_has_no_active_tenant(self):
        from tenants.models import TenantMembership

        self.staff.active_workspace = None
        self.staff.save(update_fields=["active_workspace"])
        TenantMembership.objects.create(user=self.staff, tenant=self.tenant_b)

        self.login(self.staff)
        res = self.client.delete(f"/api/team/members/{self.editor_a1.id}/delete/")
        self.assertEqual(res.status_code, 400, res.content)
        self.assertIn("active tenant", res.data.get("detail", "").lower())


class MemberPatchTest(_Base):
    def test_workspace_admin_changes_role_in_their_workspace(self):
        self.login(self.admin_a1)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        m = WorkspaceMembership.objects.get(user=self.editor_a1, workspace=self.workspace_a1)
        self.assertEqual(m.role, "viewer")

    def test_workspace_admin_cannot_touch_other_workspace_memberships(self):
        # Pre-existing membership of editor in A2 (admin_a1 doesn't admin A2).
        WorkspaceMembership.objects.create(
            user=self.editor_a1, workspace=self.workspace_a2, role="editor",
        )
        self.login(self.admin_a1)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"memberships": [{"workspace_id": str(self.workspace_a2.id), "role": "viewer"}]},
            format="json",
        )
        self.assertEqual(res.status_code, 403)
        m = WorkspaceMembership.objects.get(user=self.editor_a1, workspace=self.workspace_a2)
        self.assertEqual(m.role, "editor")  # untouched

    def test_workspace_admin_cannot_promote_to_owner(self):
        self.login(self.admin_a1)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"is_tenant_owner": True}, format="json",
        )
        self.assertEqual(res.status_code, 403)
        self.editor_a1.refresh_from_db()
        self.assertFalse(self.editor_a1.is_tenant_owner)

    def test_owner_can_promote_to_owner(self):
        self.login(self.owner_a)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"is_tenant_owner": True, "current_password": "x"}, format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.editor_a1.refresh_from_db()
        self.assertTrue(self.editor_a1.is_tenant_owner)

    def test_demoting_last_owner_blocked(self):
        # owner_a is the sole owner of tenant_a.
        self.login(self.owner_a)
        res = self.client.patch(
            f"/api/team/members/{self.owner_a.id}/",
            {"is_tenant_owner": False, "current_password": "x"}, format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("last owner", res.data["detail"])
        self.owner_a.refresh_from_db()
        self.assertTrue(self.owner_a.is_tenant_owner)

    def test_editor_cannot_use_patch_as_read_channel(self):
        """An editor with no admin authority anywhere must be rejected by
        the top-level gate before the endpoint touches the DB — they
        cannot use an empty PATCH to read another member's full record."""
        self.login(self.editor_a1)
        res = self.client.patch(
            f"/api/team/members/{self.owner_a.id}/",
            {}, format="json",
        )
        self.assertEqual(res.status_code, 403)

    def test_empty_patch_rejected_even_for_authorized_caller(self):
        """An owner submitting an empty body gets 400, not a free read of
        the full member record. Closes the read-channel for ANY caller."""
        self.login(self.owner_a)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {}, format="json",
        )
        self.assertEqual(res.status_code, 400)

    def test_workspace_admin_response_filtered_to_their_scope(self):
        """When a workspace admin patches a target who has memberships in
        OTHER workspaces, the response must NOT leak those — admins of W1
        shouldn't learn whether the target also belongs to W2/W3."""
        # Pre-existing memberships: editor_a1 in A1 (admin scope) AND in A2 (out of scope).
        WorkspaceMembership.objects.create(
            user=self.editor_a1, workspace=self.workspace_a2, role="editor",
        )
        self.login(self.admin_a1)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        ws_ids = {str(m["workspace_id"]) for m in res.data["memberships"]}
        self.assertEqual(ws_ids, {str(self.workspace_a1.id)})

    def test_owner_response_includes_full_membership_graph(self):
        """Owners and staff get the full picture — the scope filter only
        applies to workspace-admin callers."""
        WorkspaceMembership.objects.create(
            user=self.editor_a1, workspace=self.workspace_a2, role="editor",
        )
        self.login(self.owner_a)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"memberships": [
                {"workspace_id": str(self.workspace_a1.id), "role": "viewer"},
                {"workspace_id": str(self.workspace_a2.id), "role": "editor"},
            ]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        ws_ids = {str(m["workspace_id"]) for m in res.data["memberships"]}
        self.assertEqual(ws_ids, {str(self.workspace_a1.id), str(self.workspace_a2.id)})

    def test_viewer_cannot_use_patch_as_read_channel(self):
        viewer = create_user_with_tenant(
            tenant=self.tenant_a,
            email="viewer@example.com", password="x",
        )
        WorkspaceMembership.objects.create(
            user=viewer, workspace=self.workspace_a1, role="viewer",
        )
        self.login(viewer)
        res = self.client.patch(
            f"/api/team/members/{self.owner_a.id}/",
            {}, format="json",
        )
        self.assertEqual(res.status_code, 403)

    def test_editor_cannot_use_delete_as_action(self):
        """Same gate applies to DELETE — viewers/editors get 403 before
        any check that might otherwise leak existence info via 404."""
        self.login(self.editor_a1)
        res = self.client.delete(
            f"/api/team/members/{self.owner_a.id}/delete/?workspace={self.workspace_a1.id}",
        )
        self.assertEqual(res.status_code, 403)


class MemberDeleteTest(_Base):
    def test_workspace_admin_drops_membership(self):
        self.login(self.admin_a1)
        res = self.client.delete(
            f"/api/team/members/{self.editor_a1.id}/delete/?workspace={self.workspace_a1.id}",
        )
        self.assertEqual(res.status_code, 204)
        self.assertFalse(
            WorkspaceMembership.objects
            .filter(user=self.editor_a1, workspace=self.workspace_a1).exists()
        )
        # User still in tenant.
        self.editor_a1.refresh_from_db()
        self.assertEqual(self.editor_a1.tenant_id, self.tenant_a.id)

    def test_workspace_admin_cannot_remove_from_tenant(self):
        self.login(self.admin_a1)
        res = self.client.delete(f"/api/team/members/{self.editor_a1.id}/delete/")
        self.assertEqual(res.status_code, 403)

    def test_owner_removes_from_tenant_drops_all(self):
        self.login(self.owner_a)
        res = self.client.delete(f"/api/team/members/{self.editor_a1.id}/delete/")
        self.assertEqual(res.status_code, 204)
        self.editor_a1.refresh_from_db()
        self.assertIsNone(self.editor_a1.tenant_id)
        self.assertFalse(WorkspaceMembership.objects.filter(user=self.editor_a1).exists())

    def test_owner_cannot_remove_self_from_tenant_via_team_endpoint(self):
        self.login(self.owner_a)
        res = self.client.delete(f"/api/team/members/{self.owner_a.id}/delete/")
        self.assertEqual(res.status_code, 400)

    def test_remove_last_owner_blocked(self):
        # Make admin_a1 also owner so we have 2; then try to remove owner_a; should succeed.
        # Reset: both owners → remove one → success.
        TenantMembership.objects.update_or_create(
            user=self.admin_a1, tenant=self.tenant_a, defaults={"is_owner": True},
        )
        self.login(self.admin_a1)  # admin_a1 is now also an owner
        res = self.client.delete(
            f"/api/team/members/{self.owner_a.id}/delete/", {"current_password": "x"}, format="json",
        )
        self.assertEqual(res.status_code, 204)
        # Now admin_a1 is the sole owner; try to remove them.
        # Reload self.admin_a1.
        self.admin_a1.refresh_from_db()
        # Login as staff to attempt the removal — they bypass the
        # owner-membership requirement.
        self.login(self.staff)
        res = self.client.delete(
            f"/api/team/members/{self.admin_a1.id}/delete/", {"current_password": "x"}, format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("last owner", res.data["detail"])


class OwnershipRequiresSuperuserTest(_Base):
    """Staff vs superuser: removing an owner is an ownership change."""

    def setUp(self):
        super().setUp()
        # Second owner so the last-owner guard isn't what blocks the call.
        TenantMembership.objects.update_or_create(
            user=self.admin_a1, tenant=self.tenant_a, defaults={"is_owner": True},
        )
        self.plain_staff = create_user_with_tenant(
            tenant=self.tenant_a, email="plain-staff@example.com", password="x", is_staff=True,
        )

    def test_plain_staff_cannot_remove_an_owner(self):
        self.login(self.plain_staff)
        res = self.client.delete(f"/api/team/members/{self.owner_a.id}/delete/")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["code"], "owner_remove_forbidden")
        self.assertTrue(TenantMembership.objects.filter(user=self.owner_a, tenant=self.tenant_a).exists())

    def test_plain_staff_can_remove_a_non_owner_member(self):
        self.login(self.plain_staff)
        res = self.client.delete(f"/api/team/members/{self.editor_a1.id}/delete/")
        self.assertEqual(res.status_code, 204)

    def test_superuser_can_remove_an_owner(self):
        self.login(self.staff)  # superuser
        res = self.client.delete(
            f"/api/team/members/{self.owner_a.id}/delete/", {"current_password": "x"}, format="json",
        )
        self.assertEqual(res.status_code, 204)

    def test_owner_change_blocked_in_hijacked_session(self):
        self.login(self.staff)
        session = self.client.session
        session["hijack_history"] = [str(self.staff.pk)]
        session.save()
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/", {"is_tenant_owner": True}, format="json",
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["code"], "hijacked_session")


class HijackOwnershipGuardsTest(_Base):
    """Every ownership change is refused from an impersonated session."""

    def setUp(self):
        super().setUp()
        self.login(self.owner_a)
        session = self.client.session
        session["hijack_history"] = [str(self.staff.pk)]
        session.save()

    def _assert_blocked(self, res):
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["code"], "hijacked_session")

    def test_owner_invite_blocked(self):
        self._assert_blocked(self.client.post(
            "/api/team/invites/", {"email": "new@example.com", "is_tenant_owner": True}, format="json",
        ))

    def test_owner_invite_resend_blocked(self):
        invite = Invite.objects.create(
            tenant=self.tenant_a, email="pending@example.com", is_tenant_owner=True, invited_by=self.owner_a,
        )
        self._assert_blocked(self.client.post(f"/api/team/invites/{invite.id}/resend/"))

    def test_owner_removal_blocked(self):
        TenantMembership.objects.update_or_create(
            user=self.admin_a1, tenant=self.tenant_a, defaults={"is_owner": True},
        )
        self._assert_blocked(self.client.delete(f"/api/team/members/{self.admin_a1.id}/delete/"))


class ProtectedPlatformAccountTest(_Base):
    def test_plain_staff_cannot_change_a_superusers_roles(self):
        plain = create_user_with_tenant(
            tenant=self.tenant_a, email="plain@example.com", password="x", is_staff=True,
        )
        self.login(plain)
        res = self.client.patch(
            f"/api/team/members/{self.staff.id}/",
            {"memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}]},
            format="json",
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["code"], "protected_account")


class ProtectedAccountEnumerationTest(_Base):
    def test_other_tenant_staff_is_a_plain_404(self):
        # owner_b (tenant B) probes the superuser who has no membership in B:
        # same 404 as any unknown member, no protected_account leak.
        outsider_staff = User.objects.create_user(email="other-staff@example.com", password="x", is_staff=True)
        self.login(self.owner_b)
        res = self.client.patch(
            f"/api/team/members/{outsider_staff.id}/", {"memberships": []}, format="json",
        )
        self.assertEqual(res.status_code, 404)


class OwnerErrorsHaveCodesTest(_Base):
    def test_plain_staff_promote_has_a_code(self):
        plain = create_user_with_tenant(tenant=self.tenant_a, email="plain2@example.com", password="x", is_staff=True)
        self.login(plain)
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/", {"is_tenant_owner": True}, format="json",
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.data["code"], "owner_promote_forbidden")


class OwnershipChangesRequireReauthTest(_Base):
    """Ownership grants / removals re-authenticate the caller (api.reauth):
    without `current_password` → 400 `required` and nothing changes."""

    def setUp(self):
        from axes.utils import reset as axes_reset

        axes_reset()
        super().setUp()
        mail.outbox = []
        self.login(self.owner_a)

    def _assert_required(self, res):
        self.assertEqual(res.status_code, 400, res.content)
        self.assertEqual(res.data["code"], "required")
        self.assertIn("current_password", res.data)

    def _is_owner(self, user):
        return TenantMembership.objects.get(user=user, tenant=self.tenant_a).is_owner

    def _owner_invite(self):
        return Invite.objects.create(
            tenant=self.tenant_a, email="pending@example.com", is_tenant_owner=True, invited_by=self.owner_a,
        )

    # -- Invites --

    def test_owner_invite_create(self):
        body = {"email": "new-owner@example.com", "is_tenant_owner": True}
        self._assert_required(self.client.post("/api/team/invites/", body, format="json"))
        self.assertFalse(Invite.objects.filter(email="new-owner@example.com").exists())
        self.assertEqual(mail.outbox, [])

        res = self.client.post("/api/team/invites/", {**body, "current_password": "x"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(Invite.objects.get(email="new-owner@example.com").is_tenant_owner)

    def test_owner_invite_create_wrong_password(self):
        res = self.client.post("/api/team/invites/", {
            "email": "new-owner@example.com", "is_tenant_owner": True, "current_password": "wrong",
        }, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["code"], "current_password_invalid")
        self.assertFalse(Invite.objects.filter(email="new-owner@example.com").exists())

    def test_non_owner_invite_needs_no_password(self):
        res = self.client.post("/api/team/invites/", {
            "email": "editor@example.com",
            "memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "editor"}],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)

    def test_owner_invite_resend(self):
        invite = self._owner_invite()
        old_token, old_expiry = invite.token, invite.expires_at
        self._assert_required(self.client.post(f"/api/team/invites/{invite.id}/resend/", {}, format="json"))
        invite.refresh_from_db()
        self.assertEqual((invite.token, invite.expires_at), (old_token, old_expiry))
        self.assertEqual(mail.outbox, [])

        res = self.client.post(f"/api/team/invites/{invite.id}/resend/", {"current_password": "x"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        invite.refresh_from_db()
        self.assertNotEqual(invite.token, old_token)

    def test_non_owner_invite_resend_needs_no_password(self):
        invite = Invite.objects.create(tenant=self.tenant_a, email="ed@example.com", invited_by=self.owner_a)
        InviteWorkspaceRole.objects.create(invite=invite, workspace=self.workspace_a1, role="editor")
        res = self.client.post(f"/api/team/invites/{invite.id}/resend/")
        self.assertEqual(res.status_code, 200, res.content)

    # -- Members --

    def test_promote_to_owner(self):
        url = f"/api/team/members/{self.editor_a1.id}/"
        self._assert_required(self.client.patch(url, {"is_tenant_owner": True}, format="json"))
        self.assertFalse(self._is_owner(self.editor_a1))
        res = self.client.patch(url, {"is_tenant_owner": True, "current_password": "x"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(self._is_owner(self.editor_a1))

    def test_demote_owner(self):
        TenantMembership.objects.filter(user=self.admin_a1, tenant=self.tenant_a).update(is_owner=True)
        url = f"/api/team/members/{self.admin_a1.id}/"
        self._assert_required(self.client.patch(url, {"is_tenant_owner": False}, format="json"))
        self.assertTrue(self._is_owner(self.admin_a1))
        res = self.client.patch(url, {"is_tenant_owner": False, "current_password": "x"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertFalse(self._is_owner(self.admin_a1))

    def test_unchanged_owner_flag_needs_no_password(self):
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/", {"is_tenant_owner": False}, format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)

    def test_workspace_role_patch_needs_no_password(self):
        res = self.client.patch(
            f"/api/team/members/{self.editor_a1.id}/",
            {"memberships": [{"workspace_id": str(self.workspace_a1.id), "role": "viewer"}]},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(
            WorkspaceMembership.objects.get(user=self.editor_a1, workspace=self.workspace_a1).role, "viewer",
        )

    def test_remove_owner(self):
        TenantMembership.objects.filter(user=self.admin_a1, tenant=self.tenant_a).update(is_owner=True)
        url = f"/api/team/members/{self.admin_a1.id}/delete/"
        self._assert_required(self.client.delete(url))
        self.assertTrue(TenantMembership.objects.filter(user=self.admin_a1, tenant=self.tenant_a).exists())
        self.assertTrue(WorkspaceMembership.objects.filter(user=self.admin_a1).exists())
        res = self.client.delete(url, {"current_password": "x"}, format="json")
        self.assertEqual(res.status_code, 204)
        self.assertFalse(TenantMembership.objects.filter(user=self.admin_a1, tenant=self.tenant_a).exists())

    def test_remove_non_owner_needs_no_password(self):
        res = self.client.delete(f"/api/team/members/{self.editor_a1.id}/delete/")
        self.assertEqual(res.status_code, 204)
