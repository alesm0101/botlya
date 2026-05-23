from django.test import TestCase, RequestFactory

from accounts.models import User
from core.permissions import (
    IsSuperAdmin,
    IsTenantAdmin,
    IsTenantEditor,
    IsTenantMember,
    IsTenantOwner,
    IsTenantOwnerOrWorkspaceAdmin,
    IsTenantViewer,
)
from core.tests.factories import create_user_with_membership, create_user_with_tenant
from pages.models import Page
from tenants.middleware import TenantMiddleware
from tenants.models import Tenant, Workspace, WorkspaceMembership


class PermissionTestBase(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.middleware = TenantMiddleware(lambda request: request)
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def _make_request(self, user):
        request = self.factory.get("/")
        request.user = user
        self.middleware(request)
        return request


class IsSuperAdminTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsSuperAdmin()

    def test_platform_staff_without_tenant(self):
        user = User.objects.create_user(
            username="platform_admin", password="test", is_staff=True
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_staff_with_tenant_denied(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="tenant_staff", password="test",
            is_staff=True, tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_non_staff_denied(self):
        user = User.objects.create_user(username="regular", password="test")
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_tenant_owner_denied(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="admin", is_tenant_owner=True,
            username="tenant_sa", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))


class IsTenantOwnerTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantOwner()

    def test_tenant_owner_allowed(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="admin", is_tenant_owner=True,
            username="owner", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_workspace_admin_without_owner_flag_denied(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="ws_admin", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_staff_without_tenant_bypasses(self):
        user = User.objects.create_user(username="staff", password="test", is_staff=True)
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))


class IsTenantMemberTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantMember()

    def test_user_with_tenant(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="viewer",
            username="member", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_user_without_tenant(self):
        user = User.objects.create_user(username="no_tenant", password="test")
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_staff_without_tenant_bypasses(self):
        user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))


class IsTenantAdminTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantAdmin()

    def test_admin_role_allowed(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_editor_role_denied(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="editor", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_viewer_role_denied(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="viewer",
            username="viewer", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_no_membership_denied(self):
        # User belongs to tenant but has no membership in their active workspace.
        user = create_user_with_tenant(
            tenant=self.tenant,
            username="no_membership", password="test",
            active_workspace=self.workspace,
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_staff_without_tenant_bypasses(self):
        user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_tenant_owner_without_membership_bypasses(self):
        # Owner of the tenant but no WorkspaceMembership row in their active workspace.
        user = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            username="owner_no_ws_membership", password="test",
            active_workspace=self.workspace,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))


class IsTenantEditorTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantEditor()

    def test_admin_role_allowed(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="admin",
            username="admin", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_editor_role_allowed(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="editor",
            username="editor", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_viewer_role_denied(self):
        user = create_user_with_membership(
            workspace=self.workspace, role="viewer",
            username="viewer", password="test", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_staff_without_tenant_bypasses(self):
        user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_tenant_owner_without_membership_bypasses(self):
        user = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            username="owner_no_ws_membership", password="test",
            active_workspace=self.workspace,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))


class IsTenantViewerTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantViewer()

    def test_all_roles_allowed(self):
        for role in ("admin", "editor", "viewer"):
            user = create_user_with_membership(
                workspace=self.workspace, role=role,
                username=f"user_{role}", password="test", tenant=self.tenant,
            )
            request = self._make_request(user)
            self.assertTrue(
                self.permission.has_permission(request, None),
                f"Role {role} should be allowed",
            )

    def test_user_without_tenant_denied(self):
        user = User.objects.create_user(username="no_tenant", password="test")
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_staff_without_tenant_bypasses(self):
        user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_tenant_owner_without_membership_bypasses(self):
        user = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            username="owner_no_ws_membership", password="test",
            active_workspace=self.workspace,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))


class HasObjectPermissionTests(TestCase):
    """Object-level checks rely on the *instance's* workspace, not the
    request's active workspace. This unblocks multi-workspace users acting
    on a resource outside their currently selected workspace.
    """

    def setUp(self):
        self.factory = RequestFactory()
        self.middleware = TenantMiddleware(lambda request: request)
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace_a = self.tenant.tenants_workspace_set.first()
        self.workspace_b = Workspace.objects.create(tenant=self.tenant, name="B", slug="b")
        # Page in workspace B (the "other" workspace).
        self.page_in_b = Page.objects.create(workspace=self.workspace_b, status="active")

    def _make_request(self, user):
        request = self.factory.get("/")
        request.user = user
        self.middleware(request)
        return request

    def test_admin_in_b_can_act_on_page_in_b_while_active_in_a(self):
        # User has admin in B, editor in A; active workspace is A.
        user = create_user_with_membership(
            workspace=self.workspace_a, role="editor",
            username="multi", password="x", tenant=self.tenant,
        )
        WorkspaceMembership.objects.create(user=user, workspace=self.workspace_b, role="admin")
        request = self._make_request(user)
        # Active workspace is A; under the OLD model, IsTenantAdmin.has_permission
        # would check request.role (= editor of A) and deny. The fix is at the
        # object level: has_object_permission inspects the page's workspace
        # (B) and finds the admin role there.
        self.assertTrue(IsTenantAdmin().has_object_permission(request, None, self.page_in_b))
        self.assertTrue(IsTenantEditor().has_object_permission(request, None, self.page_in_b))
        self.assertTrue(IsTenantViewer().has_object_permission(request, None, self.page_in_b))

    def test_no_membership_at_b_denied_even_with_active_in_a(self):
        # User is admin of A but has no membership in B at all.
        user = create_user_with_membership(
            workspace=self.workspace_a, role="admin",
            username="a_only", password="x", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertFalse(IsTenantAdmin().has_object_permission(request, None, self.page_in_b))
        self.assertFalse(IsTenantEditor().has_object_permission(request, None, self.page_in_b))
        self.assertFalse(IsTenantViewer().has_object_permission(request, None, self.page_in_b))

    def test_editor_in_b_denied_admin_action_on_page_in_b(self):
        # User has editor in B; should pass viewer/editor but fail admin gate.
        user = create_user_with_membership(
            workspace=self.workspace_a, role="admin",
            username="editor_b", password="x", tenant=self.tenant,
        )
        WorkspaceMembership.objects.create(user=user, workspace=self.workspace_b, role="editor")
        request = self._make_request(user)
        self.assertTrue(IsTenantViewer().has_object_permission(request, None, self.page_in_b))
        self.assertTrue(IsTenantEditor().has_object_permission(request, None, self.page_in_b))
        self.assertFalse(IsTenantAdmin().has_object_permission(request, None, self.page_in_b))

    def test_tenant_owner_without_membership_bypasses_object_check(self):
        user = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            username="owner", password="x",
            active_workspace=self.workspace_a,
        )
        request = self._make_request(user)
        self.assertTrue(IsTenantAdmin().has_object_permission(request, None, self.page_in_b))
        self.assertTrue(IsTenantEditor().has_object_permission(request, None, self.page_in_b))
        self.assertTrue(IsTenantViewer().has_object_permission(request, None, self.page_in_b))

    def test_staff_bypasses_object_check(self):
        user = User.objects.create_user(
            username="staff", password="x", is_staff=True,
        )
        request = self._make_request(user)
        self.assertTrue(IsTenantAdmin().has_object_permission(request, None, self.page_in_b))
        self.assertTrue(IsTenantEditor().has_object_permission(request, None, self.page_in_b))
        self.assertTrue(IsTenantViewer().has_object_permission(request, None, self.page_in_b))

    def test_owner_or_workspace_admin_object_check(self):
        # Tenant owner of the page's tenant → True.
        owner = create_user_with_tenant(
            tenant=self.tenant, is_owner=True,
            username="o", password="x",
        )
        request = self._make_request(owner)
        self.assertTrue(
            IsTenantOwnerOrWorkspaceAdmin().has_object_permission(request, None, self.page_in_b)
        )
        # Workspace admin of B (no tenant_owner flag) → True.
        ws_admin = create_user_with_tenant(
            tenant=self.tenant,
            username="wa", password="x",
        )
        WorkspaceMembership.objects.create(user=ws_admin, workspace=self.workspace_b, role="admin")
        request = self._make_request(ws_admin)
        self.assertTrue(
            IsTenantOwnerOrWorkspaceAdmin().has_object_permission(request, None, self.page_in_b)
        )
        # Workspace editor of B → False (admin-or-owner only).
        editor = create_user_with_tenant(tenant=self.tenant, username="e", password="x")
        WorkspaceMembership.objects.create(user=editor, workspace=self.workspace_b, role="editor")
        request = self._make_request(editor)
        self.assertFalse(
            IsTenantOwnerOrWorkspaceAdmin().has_object_permission(request, None, self.page_in_b)
        )

    def test_object_with_nested_workspace_resolution(self):
        # PageTranslation has no .workspace FK; the helper walks .page.workspace.
        from pages.models import PageTranslation
        translation = PageTranslation.objects.create(
            page=self.page_in_b, workspace=self.workspace_b,
            locale="es", title="t",
        )
        # User has admin in B → has access to its translations.
        user = create_user_with_membership(
            workspace=self.workspace_b, role="admin",
            username="b_admin", password="x", tenant=self.tenant,
        )
        request = self._make_request(user)
        self.assertTrue(IsTenantAdmin().has_object_permission(request, None, translation))
