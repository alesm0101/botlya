from decimal import Decimal

from django.test import TestCase
from rest_framework.exceptions import PermissionDenied

from billing.limits import check_plan_limit
from billing.models import Plan, Subscription
from products.models import Category
from tenants.models import Tenant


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
