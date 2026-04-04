from django.test import TestCase

from accounts.models import User
from tenants.models import Tenant, TenantBranch


class UserModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_user_with_tenant(self):
        user = User.objects.create_user(
            username="john", password="testpass123",
            tenant=self.tenant, workspace=self.workspace,
        )
        self.assertEqual(user.tenant, self.tenant)
        self.assertEqual(user.workspace, self.workspace)
        self.assertEqual(user.role, "viewer")
        self.assertIsNone(user.branch)

    def test_create_user_without_tenant(self):
        user = User.objects.create_user(username="admin", password="testpass123")
        self.assertIsNone(user.tenant)

    def test_create_superuser_without_tenant(self):
        user = User.objects.create_superuser(
            username="superadmin", password="testpass123"
        )
        self.assertTrue(user.is_superuser)
        self.assertIsNone(user.tenant)

    def test_user_role_assignment(self):
        user = User.objects.create_user(
            username="editor", password="testpass123",
            tenant=self.tenant, workspace=self.workspace, role="editor",
        )
        self.assertEqual(user.role, "editor")

    def test_user_with_branch(self):
        branch = TenantBranch.objects.create(
            tenant=self.tenant, name="Sales", type="department"
        )
        user = User.objects.create_user(
            username="salesperson",
            password="testpass123",
            tenant=self.tenant,
            workspace=self.workspace,
            branch=branch,
        )
        self.assertEqual(user.branch, branch)

    def test_branch_deleted_sets_null(self):
        branch = TenantBranch.objects.create(
            tenant=self.tenant, name="Old Dept", type="department"
        )
        user = User.objects.create_user(
            username="worker",
            password="testpass123",
            tenant=self.tenant,
            workspace=self.workspace,
            branch=branch,
        )
        branch.delete()
        user.refresh_from_db()
        self.assertIsNone(user.branch)

    def test_str_representation(self):
        user = User.objects.create_user(username="john", password="testpass123")
        self.assertEqual(str(user), "john")

    def test_tenant_users_related_name(self):
        User.objects.create_user(
            username="user1", password="testpass123",
            tenant=self.tenant, workspace=self.workspace,
        )
        User.objects.create_user(
            username="user2", password="testpass123",
            tenant=self.tenant, workspace=self.workspace,
        )
        self.assertEqual(self.tenant.users.count(), 2)

    def test_default_role_is_viewer(self):
        user = User.objects.create_user(username="newuser", password="testpass123")
        self.assertEqual(user.role, "viewer")

    def test_all_role_choices_valid(self):
        valid_roles = ["superadmin", "admin", "editor", "viewer"]
        for role in valid_roles:
            user = User.objects.create_user(
                username=f"user_{role}",
                password="testpass123",
                tenant=self.tenant,
                workspace=self.workspace,
                role=role,
            )
            self.assertEqual(user.role, role)
