import re

from django.contrib.auth import authenticate
from django.db import IntegrityError, transaction
from django.test import RequestFactory, TestCase

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from tenants.models import Tenant, TenantBranch, TenantMembership, WorkspaceMembership


class UserEmailCaseInsensitiveUniqueTest(TestCase):
    """`User.save()` lowercases emails, but writes that bypass it
    (`QuerySet.update`, raw SQL) must still not produce two accounts whose
    emails differ only in case: the DB enforces unique `Lower(email)`."""

    def test_db_rejects_case_only_duplicate(self):
        User.objects.create_user(email="ada@example.com", password="x")
        other = User.objects.create_user(email="bob@example.com", password="x")
        with self.assertRaises(IntegrityError), transaction.atomic():
            User.objects.filter(pk=other.pk).update(email="ADA@example.com")


class CreateSuperuserEmailAddressTest(TestCase):
    """`createsuperuser` goes through `UserManager.create_superuser`, not the
    admin form, so it must also leave a verified primary allauth
    `EmailAddress` (otherwise allauth wipes the password on the first
    Google login)."""

    def test_create_superuser_creates_verified_primary_email_address(self):
        from allauth.account.models import EmailAddress

        user = User.objects.create_superuser(email="Root@Example.com", password="x")
        address = EmailAddress.objects.get(user=user)
        self.assertEqual(address.email, "root@example.com")
        self.assertTrue(address.verified)
        self.assertTrue(address.primary)


class CreateSuperuserEmailClashTest(TestCase):
    def test_rejects_email_held_by_another_users_verified_email_address(self):
        from allauth.account.models import EmailAddress

        other = User.objects.create_user(email="other@example.com", password="x")
        EmailAddress.objects.create(user=other, email="root@example.com", verified=True, primary=False)
        from django.core.exceptions import ValidationError

        with self.assertRaises(ValidationError):
            User.objects.create_superuser(email="root@example.com", password="x")
        self.assertFalse(User.objects.filter(email="root@example.com").exists())


class CreateSuperuserCommandTest(TestCase):
    def test_email_clash_is_a_clean_command_error(self):
        from allauth.account.models import EmailAddress
        from django.core.management import CommandError, call_command

        other = User.objects.create_user(email="other@example.com", password="x")
        EmailAddress.objects.create(user=other, email="root@example.com", verified=True, primary=False)
        with self.assertRaises(CommandError):
            call_command("createsuperuser", "--noinput", email="root@example.com", verbosity=0)


class DefaultWorkspaceTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.user = User.objects.create_user(email="u@example.com", password="x")

    def test_none_without_any_membership(self):
        self.assertIsNone(self.user.default_workspace())

    def test_workspace_membership(self):
        WorkspaceMembership.objects.create(user=self.user, workspace=self.workspace, role="viewer")
        self.assertEqual(self.user.default_workspace(), self.workspace)

    def test_tenant_owner_without_workspace_membership(self):
        TenantMembership.objects.create(user=self.user, tenant=self.tenant, is_owner=True)
        self.assertEqual(self.user.default_workspace(), self.workspace)

    def test_skips_soft_deleted_and_inactive_tenant_workspaces(self):
        WorkspaceMembership.objects.create(user=self.user, workspace=self.workspace, role="viewer")
        # The WorkspaceMembership signal already created the TenantMembership.
        TenantMembership.objects.filter(user=self.user, tenant=self.tenant).update(is_owner=True)
        self.workspace.soft_delete()
        self.assertIsNone(self.user.default_workspace())
        other = Tenant.objects.create(name="Inactive", active=False)
        TenantMembership.objects.create(user=self.user, tenant=other, is_owner=True)
        self.assertIsNone(self.user.default_workspace())

    def test_non_owner_tenant_member_gets_none(self):
        TenantMembership.objects.create(user=self.user, tenant=self.tenant, is_owner=False)
        self.assertIsNone(self.user.default_workspace())


class UserAuthIdentifierTest(TestCase):
    """USERNAME_FIELD = 'email' is the modern Django/SaaS convention and
    silences auth.W004. These tests pin the contract."""

    def setUp(self):
        # axes requires a real request; supply one for any authenticate() call.
        self.request = RequestFactory().post("/api/auth/login/")

    def test_username_field_is_email(self):
        self.assertEqual(User.USERNAME_FIELD, "email")
        self.assertEqual(User.REQUIRED_FIELDS, [])

    def test_create_user_email_first(self):
        user = User.objects.create_user(email="ada@example.com", password="x")
        self.assertEqual(user.email, "ada@example.com")
        self.assertTrue(user.check_password("x"))

    def test_create_user_legacy_call_still_works(self):
        # 100+ pre-existing test fixtures pass `username=...` without an
        # email and rely on User.save()'s placeholder fallback. This keeps
        # them green without a mass rewrite.
        user = User.objects.create_user(username="legacy", password="x")
        self.assertEqual(user.username, "legacy")
        self.assertTrue(user.email.startswith("placeholder-"))
        self.assertTrue(user.email.endswith("@test.invalid"))

    def test_create_user_normalizes_email(self):
        user = User.objects.create_user(email="Ada@Example.COM", password="x")
        # User.save() lowercases; manager normalizes the domain. Both run.
        self.assertEqual(user.email, "ada@example.com")

    def test_authenticate_by_email(self):
        User.objects.create_user(email="grace@example.com", password="hopper")
        u = authenticate(request=self.request, username="grace@example.com", password="hopper")
        self.assertIsNotNone(u)
        self.assertEqual(u.email, "grace@example.com")

    def test_authenticate_wrong_password_returns_none(self):
        User.objects.create_user(email="alan@example.com", password="turing")
        u = authenticate(request=self.request, username="alan@example.com", password="wrong")
        self.assertIsNone(u)

    def test_two_users_can_share_username(self):
        # Display handle is intentionally non-unique.
        User.objects.create_user(email="jorge1@example.com", password="x", username="jorge")
        User.objects.create_user(email="jorge2@example.com", password="x", username="jorge")
        self.assertEqual(User.objects.filter(username="jorge").count(), 2)


class PublicIdGenerationTest(TestCase):
    """User.public_id is the customer-facing stable identifier. System-
    generated at create-time, immutable thereafter, format-validated, and
    unique across the table."""

    PATTERN = re.compile(r"^BTL-[A-Z2-9]{6}$")

    def test_public_id_generated_on_create(self):
        user = User.objects.create_user(email="ada@example.com", password="x")
        self.assertTrue(user.public_id)
        self.assertTrue(self.PATTERN.match(user.public_id))

    def test_public_id_format_excludes_confusables(self):
        # Generate a batch and verify no I/O/0/1 ever leak in.
        ids = [
            User.objects.create_user(email=f"user{i}@example.com", password="x").public_id
            for i in range(20)
        ]
        for pid in ids:
            self.assertNotRegex(pid, r"[IO01]")
            self.assertTrue(self.PATTERN.match(pid))

    def test_public_id_is_unique(self):
        from django.db import IntegrityError
        u1 = User.objects.create_user(email="u1@example.com", password="x")
        with self.assertRaises(IntegrityError):
            User.objects.create(email="u2@example.com", public_id=u1.public_id)

    def test_public_id_is_set_on_legacy_create_user_calls(self):
        # The 100+ legacy create_user(username=...) callers don't pass an
        # email, but they should still get a valid public_id.
        user = User.objects.create_user(username="legacy", password="x")
        self.assertTrue(self.PATTERN.match(user.public_id))

    def test_explicit_public_id_at_create_is_preserved(self):
        # Internal/management code may want to set a specific public_id (e.g.
        # custom imports). The save() generator only fires when the field is
        # blank.
        user = User.objects.create_user(email="custom@example.com", password="x", public_id="BTL-MYCODE")
        self.assertEqual(user.public_id, "BTL-MYCODE")


class UserModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_user_with_tenant(self):
        user = create_user_with_tenant(
            tenant=self.tenant,
            username="john", password="testpass123",
            active_workspace=self.workspace,
        )
        # Tenant membership now lives in TenantMembership.
        self.assertEqual(user.tenant, self.tenant)
        self.assertEqual(user.active_workspace, self.workspace)
        self.assertFalse(user.is_tenant_owner)
        self.assertIsNone(user.role_for(self.workspace))
        # Branch lives on the membership now.
        membership = TenantMembership.objects.get(user=user, tenant=self.tenant)
        self.assertIsNone(membership.branch)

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
        user = create_user_with_tenant(
            tenant=self.tenant,
            username="editor", password="testpass123",
            active_workspace=self.workspace,
        )
        WorkspaceMembership.objects.create(
            user=user, workspace=self.workspace, role="editor"
        )
        self.assertEqual(user.role_for(self.workspace), "editor")

    def test_role_for_returns_none_without_membership(self):
        user = create_user_with_tenant(
            tenant=self.tenant,
            username="orphan", password="testpass123",
            active_workspace=self.workspace,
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
        user = create_user_with_tenant(
            tenant=self.tenant,
            branch=branch,
            username="salesperson",
            password="testpass123",
            active_workspace=self.workspace,
        )
        membership = TenantMembership.objects.get(user=user, tenant=self.tenant)
        self.assertEqual(membership.branch, branch)

    def test_branch_deleted_sets_null(self):
        branch = TenantBranch.objects.create(
            tenant=self.tenant, name="Old Dept", type="department"
        )
        user = create_user_with_tenant(
            tenant=self.tenant,
            branch=branch,
            username="worker",
            password="testpass123",
            active_workspace=self.workspace,
        )
        branch.delete()
        membership = TenantMembership.objects.get(user=user, tenant=self.tenant)
        self.assertIsNone(membership.branch)

    def test_str_representation(self):
        user = User.objects.create_user(username="john", password="testpass123")
        self.assertEqual(str(user), "john")

    def test_tenant_memberships_related_name(self):
        create_user_with_tenant(
            tenant=self.tenant,
            username="user1", password="testpass123",
            active_workspace=self.workspace,
        )
        create_user_with_tenant(
            tenant=self.tenant,
            username="user2", password="testpass123",
            active_workspace=self.workspace,
        )
        self.assertEqual(self.tenant.tenant_memberships.count(), 2)


class WorkspaceMembershipTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.user = create_user_with_tenant(
            tenant=self.tenant,
            username="member", password="testpass123",
            active_workspace=self.workspace,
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
