import re

from django.test import TestCase

from tenants.models import (
    Tenant,
    TenantBranch,
    TenantMembership,
    TenantProfile,
    Workspace,
)


class TenantModelTest(TestCase):
    def test_create_tenant(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        self.assertEqual(tenant.name, "Acme Corp")
        self.assertEqual(tenant.slug, "acme-corp")
        self.assertTrue(tenant.active)

    def test_slug_auto_generated(self):
        tenant = Tenant.objects.create(name="My Test Company")
        self.assertEqual(tenant.slug, "my-test-company")

    def test_slug_not_overwritten(self):
        tenant = Tenant.objects.create(name="Acme Corp", slug="custom-slug")
        self.assertEqual(tenant.slug, "custom-slug")

    def test_str_representation(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        self.assertEqual(str(tenant), "Acme Corp")

    def test_ordering(self):
        Tenant.objects.create(name="Zebra Inc")
        Tenant.objects.create(name="Alpha LLC")
        tenants = list(Tenant.objects.values_list("name", flat=True))
        self.assertEqual(tenants, ["Alpha LLC", "Zebra Inc"])


class TenantPublicIdTest(TestCase):
    """Tenant.public_id is the customer-facing identifier shown in /settings.
    Distinct prefix (`BTL-T-`) from User.public_id (`BTL-`) so support
    can tell entity types apart at a glance."""

    PATTERN = re.compile(r"^BTL-T-[A-Z2-9]{6}$")

    def test_public_id_generated_on_create(self):
        tenant = Tenant.objects.create(name="Acme")
        self.assertTrue(self.PATTERN.match(tenant.public_id))

    def test_public_id_distinct_prefix_from_user(self):
        tenant = Tenant.objects.create(name="Acme")
        self.assertTrue(tenant.public_id.startswith("BTL-T-"))

    def test_public_id_excludes_confusables(self):
        ids = [
            Tenant.objects.create(name=f"Tenant {i}").public_id
            for i in range(20)
        ]
        for pid in ids:
            self.assertNotRegex(pid, r"[IO01]")
            self.assertTrue(self.PATTERN.match(pid))

    def test_public_id_is_unique(self):
        from django.db import IntegrityError
        t1 = Tenant.objects.create(name="A")
        with self.assertRaises(IntegrityError):
            Tenant.objects.create(name="B", public_id=t1.public_id)

    def test_explicit_public_id_at_create_is_preserved(self):
        tenant = Tenant.objects.create(name="Custom", public_id="BTL-T-MYCODE")
        self.assertEqual(tenant.public_id, "BTL-T-MYCODE")


class WorkspaceModelTest(TestCase):
    def test_default_workspace_created_on_tenant_creation(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        workspaces = Workspace.objects.filter(tenant=tenant)
        self.assertEqual(workspaces.count(), 1)
        ws = workspaces.first()
        self.assertEqual(ws.name, "Default")
        self.assertTrue(ws.active)

    def test_workspace_belongs_to_tenant(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        workspace = tenant.tenants_workspace_set.first()
        self.assertEqual(workspace.tenant, tenant)

    def test_str_representation(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        workspace = tenant.tenants_workspace_set.first()
        self.assertIn("Default", str(workspace))

    def test_multiple_workspaces_per_tenant(self):
        tenant = Tenant.objects.create(name="Acme Corp")
        Workspace.objects.create(tenant=tenant, name="Second Workspace")
        self.assertEqual(tenant.tenants_workspace_set.count(), 2)


class TenantProfileModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")

    def test_create_profile(self):
        profile = TenantProfile.objects.create(
            tenant=self.tenant,
            tax_id="B12345678",
            fiscal_address="123 Main St, Madrid",
        )
        self.assertEqual(profile.tax_id, "B12345678")
        self.assertEqual(profile.fiscal_address, "123 Main St, Madrid")
        self.assertEqual(profile.tenant, self.tenant)

    def test_str_representation(self):
        profile = TenantProfile.objects.create(tenant=self.tenant)
        self.assertEqual(str(profile), "Profile: Acme Corp")

    def test_one_to_one_relationship(self):
        TenantProfile.objects.create(tenant=self.tenant)
        self.assertEqual(self.tenant.profile.tenant, self.tenant)

    def test_profile_defaults_blank(self):
        profile = TenantProfile.objects.create(tenant=self.tenant)
        self.assertEqual(profile.tax_id, "")
        self.assertEqual(profile.fiscal_address, "")
        self.assertFalse(profile.logo)


class TenantBranchModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")

    def test_create_branch(self):
        branch = TenantBranch.objects.create(
            tenant=self.tenant,
            name="Main Office",
            type="branch",
            address="456 Oak Ave",
            phone="+34600000000",
            email="office@acme.com",
            is_main=True,
        )
        self.assertEqual(branch.name, "Main Office")
        self.assertEqual(branch.type, "branch")
        self.assertTrue(branch.is_main)

    def test_create_department(self):
        dept = TenantBranch.objects.create(
            tenant=self.tenant,
            name="Accounting",
            type="department",
            email="accounting@acme.com",
        )
        self.assertEqual(dept.type, "department")
        self.assertFalse(dept.is_main)

    def test_str_representation(self):
        branch = TenantBranch.objects.create(
            tenant=self.tenant, name="Sales", type="department"
        )
        self.assertEqual(str(branch), "Sales (Department)")

    def test_ordering_main_first(self):
        TenantBranch.objects.create(
            tenant=self.tenant, name="Warehouse", type="branch"
        )
        TenantBranch.objects.create(
            tenant=self.tenant, name="HQ", type="branch", is_main=True
        )
        branches = list(TenantBranch.objects.values_list("name", flat=True))
        self.assertEqual(branches[0], "HQ")

    def test_multiple_branches_per_tenant(self):
        TenantBranch.objects.create(
            tenant=self.tenant, name="Office A", type="branch"
        )
        TenantBranch.objects.create(
            tenant=self.tenant, name="Office B", type="branch"
        )
        TenantBranch.objects.create(
            tenant=self.tenant, name="Accounting", type="department"
        )
        self.assertEqual(self.tenant.tenants_tenantbranch_set.count(), 3)

    def test_default_type_is_branch(self):
        branch = TenantBranch.objects.create(
            tenant=self.tenant, name="New Location"
        )
        self.assertEqual(branch.type, "branch")


class TenantMembershipModelTest(TestCase):
    """Schema-level guarantees for the post 86c9qg28d membership model."""

    def setUp(self):
        from accounts.models import User

        self.tenant = Tenant.objects.create(name="Acme")
        self.other_tenant = Tenant.objects.create(name="Other")
        self.user = User.objects.create_user(
            username="u", password="x", email="u@example.com",
        )

    def test_composite_owner_index_exists(self):
        """`tm_tenant_owner_idx` is the hot-path index for the
        last-owner guard, `user_owner_tenant_ids`, and team-list owner
        precomputation. Lock its existence so a future migration that
        drops it silently is caught."""
        from django.db import connection

        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT indexname FROM pg_indexes "
                "WHERE tablename = %s AND indexname = %s",
                ["tenants_tenantmembership", "tm_tenant_owner_idx"],
            )
            self.assertIsNotNone(cursor.fetchone(), "tm_tenant_owner_idx missing")

    def test_clean_rejects_cross_tenant_branch(self):
        """A membership in tenant A cannot point its `branch` at a
        branch owned by tenant B."""
        from django.core.exceptions import ValidationError

        foreign_branch = TenantBranch.objects.create(
            tenant=self.other_tenant, name="Other HQ",
        )
        tm = TenantMembership(
            user=self.user, tenant=self.tenant, branch=foreign_branch,
        )
        with self.assertRaises(ValidationError):
            tm.clean()

    def test_clean_allows_same_tenant_branch(self):
        same_branch = TenantBranch.objects.create(
            tenant=self.tenant, name="Acme HQ",
        )
        tm = TenantMembership(
            user=self.user, tenant=self.tenant, branch=same_branch,
        )
        tm.clean()  # must not raise

    def test_unique_per_user_tenant(self):
        from django.db import IntegrityError

        TenantMembership.objects.create(user=self.user, tenant=self.tenant)
        with self.assertRaises(IntegrityError):
            TenantMembership.objects.create(user=self.user, tenant=self.tenant)
