from decimal import Decimal

from django.test import TestCase
from rest_framework.exceptions import PermissionDenied

from billing.limits import check_plan_limit, check_workspace_limit
from billing.models import Plan, Subscription
from products.models import Category
from tenants.models import Tenant, Workspace


class PlanLimitTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.plan = Plan.objects.create(
            name="starter", price_monthly=Decimal("9.99"),
            max_products=2,
        )
        self.subscription = Subscription.objects.create(
            tenant=self.tenant, plan=self.plan,
        )

    def test_under_limit_passes(self):
        Category.objects.create(workspace=self.workspace, name="Cat 1")
        check_plan_limit(self.tenant, Category, "max_products")

    def test_at_limit_raises(self):
        Category.objects.create(workspace=self.workspace, name="Cat 1")
        Category.objects.create(workspace=self.workspace, name="Cat 2")
        with self.assertRaises(PermissionDenied):
            check_plan_limit(self.tenant, Category, "max_products")

    def test_unlimited_always_passes(self):
        self.plan.max_products = 0
        self.plan.save()
        for i in range(10):
            Category.objects.create(workspace=self.workspace, name=f"Cat {i}")
        check_plan_limit(self.tenant, Category, "max_products")

    def test_no_subscription_passes(self):
        self.subscription.delete()
        check_plan_limit(self.tenant, Category, "max_products")

    def test_canceled_subscription_passes(self):
        self.subscription.status = "canceled"
        self.subscription.save()
        Category.objects.create(workspace=self.workspace, name="Cat 1")
        Category.objects.create(workspace=self.workspace, name="Cat 2")
        check_plan_limit(self.tenant, Category, "max_products")


class WorkspaceLimitTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.plan = Plan.objects.create(
            name="starter", price_monthly=Decimal("9.99"),
            max_workspaces=2,
        )
        self.subscription = Subscription.objects.create(
            tenant=self.tenant, plan=self.plan,
        )

    def test_under_limit_passes(self):
        # Tenant already has 1 default workspace, limit is 2
        check_workspace_limit(self.tenant)

    def test_at_limit_raises(self):
        # Create a second workspace to reach limit of 2
        Workspace.objects.create(tenant=self.tenant, name="Second")
        with self.assertRaises(PermissionDenied):
            check_workspace_limit(self.tenant)

    def test_unlimited_always_passes(self):
        self.plan.max_workspaces = 0
        self.plan.save()
        for i in range(10):
            Workspace.objects.create(tenant=self.tenant, name=f"WS {i}")
        check_workspace_limit(self.tenant)

    def test_no_subscription_passes(self):
        self.subscription.delete()
        check_workspace_limit(self.tenant)

    def test_canceled_subscription_passes(self):
        self.subscription.status = "canceled"
        self.subscription.save()
        Workspace.objects.create(tenant=self.tenant, name="Second")
        check_workspace_limit(self.tenant)
