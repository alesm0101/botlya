from django.test import TestCase, RequestFactory

from accounts.models import User
from core.permissions import (
    IsSuperAdmin,
    IsTenantAdmin,
    IsTenantEditor,
    IsTenantMember,
    IsTenantOwner,
    IsTenantViewer,
)
from core.tests.factories import create_user_with_membership
from tenants.middleware import TenantMiddleware
from tenants.models import Tenant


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
        user = User.objects.create_user(
            username="no_membership", password="test",
            tenant=self.tenant, active_workspace=self.workspace,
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
        user = User.objects.create_user(
            username="owner_no_ws_membership", password="test",
            tenant=self.tenant, active_workspace=self.workspace,
            is_tenant_owner=True,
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
        user = User.objects.create_user(
            username="owner_no_ws_membership", password="test",
            tenant=self.tenant, active_workspace=self.workspace,
            is_tenant_owner=True,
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
        user = User.objects.create_user(
            username="owner_no_ws_membership", password="test",
            tenant=self.tenant, active_workspace=self.workspace,
            is_tenant_owner=True,
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))
