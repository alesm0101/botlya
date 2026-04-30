from django.test import TestCase

from accounts.models import User
from tenants.models import Tenant, TenantBranch, WorkspaceMembership


class UserModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_user_with_tenant(self):
        user = User.objects.create_user(
            username="john", password="testpass123",
            tenant=self.tenant, active_workspace=self.workspace,
        )
        self.assertEqual(user.tenant, self.tenant)
        self.assertEqual(user.active_workspace, self.workspace)
        self.assertFalse(user.is_tenant_owner)
        self.assertIsNone(user.role_for(self.workspace))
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

    def test_role_for_returns_membership_role(self):
        user = User.objects.create_user(
            username="editor", password="testpass123",
            tenant=self.tenant, active_workspace=self.workspace,
        )
        WorkspaceMembership.objects.create(
            user=user, workspace=self.workspace, role="editor"
        )
        self.assertEqual(user.role_for(self.workspace), "editor")

    def test_role_for_returns_none_without_membership(self):
        user = User.objects.create_user(
            username="orphan", password="testpass123",
            tenant=self.tenant, active_workspace=self.workspace,
        )
        self.assertIsNone(user.role_for(self.workspace))

    def test_role_for_handles_none_workspace(self):
        user = User.objects.create_user(username="u", password="testpass123")
        self.assertIsNone(user.role_for(None))

    def test_is_tenant_owner_default_false(self):
        user = User.objects.create_user(username="newuser", password="testpass123")
        self.assertFalse(user.is_tenant_owner)

    def test_user_with_branch(self):
        branch = TenantBranch.objects.create(
            tenant=self.tenant, name="Sales", type="department"
        )
        user = User.objects.create_user(
            username="salesperson",
            password="testpass123",
            tenant=self.tenant,
            active_workspace=self.workspace,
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
            active_workspace=self.workspace,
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
            tenant=self.tenant, active_workspace=self.workspace,
        )
        User.objects.create_user(
            username="user2", password="testpass123",
            tenant=self.tenant, active_workspace=self.workspace,
        )
        self.assertEqual(self.tenant.users.count(), 2)


class WorkspaceMembershipTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.user = User.objects.create_user(
            username="member", password="testpass123",
            tenant=self.tenant, active_workspace=self.workspace,
        )

    def test_create_membership(self):
        m = WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role="editor"
        )
        self.assertEqual(m.role, "editor")
        self.assertIn(m, self.user.memberships.all())
        self.assertIn(m, self.workspace.memberships.all())

    def test_unique_user_workspace(self):
        from django.db import IntegrityError
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role="editor"
        )
        with self.assertRaises(IntegrityError):
            WorkspaceMembership.objects.create(
                user=self.user, workspace=self.workspace, role="admin"
            )

    def test_str_representation(self):
        m = WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role="admin"
        )
        self.assertIn("member", str(m))
        self.assertIn("admin", str(m))
