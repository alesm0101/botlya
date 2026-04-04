from django.test import TestCase, RequestFactory

from accounts.models import User
from core.permissions import (
    IsSuperAdmin,
    IsTenantAdmin,
    IsTenantEditor,
    IsTenantMember,
    IsTenantViewer,
)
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
        user = User.objects.create_user(
            username="tenant_staff", password="test", is_staff=True, tenant=self.tenant, workspace=self.workspace
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_non_staff_denied(self):
        user = User.objects.create_user(username="regular", password="test")
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_tenant_superadmin_role_denied(self):
        user = User.objects.create_user(
            username="tenant_sa", password="test", tenant=self.tenant, workspace=self.workspace, role="superadmin"
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))


class IsTenantMemberTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantMember()

    def test_user_with_tenant(self):
        user = User.objects.create_user(
            username="member", password="test", tenant=self.tenant, workspace=self.workspace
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

    def test_superadmin_role_allowed(self):
        user = User.objects.create_user(
            username="sa", password="test", tenant=self.tenant, workspace=self.workspace, role="superadmin"
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_admin_role_allowed(self):
        user = User.objects.create_user(
            username="admin", password="test", tenant=self.tenant, workspace=self.workspace, role="admin"
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_editor_role_denied(self):
        user = User.objects.create_user(
            username="editor", password="test", tenant=self.tenant, workspace=self.workspace, role="editor"
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_viewer_role_denied(self):
        user = User.objects.create_user(
            username="viewer", password="test", tenant=self.tenant, workspace=self.workspace, role="viewer"
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_staff_without_tenant_bypasses(self):
        user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))


class IsTenantEditorTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantEditor()

    def test_superadmin_role_allowed(self):
        user = User.objects.create_user(
            username="sa", password="test", tenant=self.tenant, workspace=self.workspace, role="superadmin"
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_admin_role_allowed(self):
        user = User.objects.create_user(
            username="admin", password="test", tenant=self.tenant, workspace=self.workspace, role="admin"
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_editor_role_allowed(self):
        user = User.objects.create_user(
            username="editor", password="test", tenant=self.tenant, workspace=self.workspace, role="editor"
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))

    def test_viewer_role_denied(self):
        user = User.objects.create_user(
            username="viewer", password="test", tenant=self.tenant, workspace=self.workspace, role="viewer"
        )
        request = self._make_request(user)
        self.assertFalse(self.permission.has_permission(request, None))

    def test_staff_without_tenant_bypasses(self):
        user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        request = self._make_request(user)
        self.assertTrue(self.permission.has_permission(request, None))


class IsTenantViewerTest(PermissionTestBase):
    def setUp(self):
        super().setUp()
        self.permission = IsTenantViewer()

    def test_all_roles_allowed(self):
        for role in ("superadmin", "admin", "editor", "viewer"):
            user = User.objects.create_user(
                username=f"user_{role}", password="test", tenant=self.tenant, workspace=self.workspace, role=role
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
