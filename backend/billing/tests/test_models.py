from decimal import Decimal

from django.test import TestCase

from billing.models import APIKey, Plan, Subscription
from tenants.models import Tenant


class PlanModelTest(TestCase):
    def test_create_plan(self):
        plan = Plan.objects.create(
            name="starter", price_monthly=Decimal("9.99"),
            max_products=50, max_posts=20, max_pages=10,
            max_users=1, max_api_requests_per_month=5000,
        )
        self.assertEqual(plan.name, "starter")
        self.assertEqual(plan.max_products, 50)
        self.assertTrue(plan.active)

    def test_str_representation(self):
        plan = Plan.objects.create(name="pro", price_monthly=Decimal("29.99"))
        self.assertEqual(str(plan), "pro")

    def test_unlimited_defaults(self):
        plan = Plan.objects.create(name="business", price_monthly=Decimal("99.99"))
        self.assertEqual(plan.max_products, 0)
        self.assertEqual(plan.max_api_requests_per_month, 0)

    def test_ordering_by_price(self):
        Plan.objects.create(name="pro", price_monthly=Decimal("29.99"))
        Plan.objects.create(name="starter", price_monthly=Decimal("9.99"))
        plans = list(Plan.objects.values_list("name", flat=True))
        self.assertEqual(plans, ["starter", "pro"])


class SubscriptionModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.plan = Plan.objects.create(name="starter", price_monthly=Decimal("9.99"))

    def test_create_subscription(self):
        sub = Subscription.objects.create(tenant=self.tenant, plan=self.plan)
        self.assertEqual(sub.status, "active")
        self.assertTrue(sub.is_active)

    def test_str_representation(self):
        sub = Subscription.objects.create(tenant=self.tenant, plan=self.plan)
        self.assertEqual(str(sub), "Acme Corp - starter (active)")

    def test_is_active_for_trialing(self):
        sub = Subscription.objects.create(
            tenant=self.tenant, plan=self.plan, status="trialing"
        )
        self.assertTrue(sub.is_active)

    def test_is_not_active_for_canceled(self):
        sub = Subscription.objects.create(
            tenant=self.tenant, plan=self.plan, status="canceled"
        )
        self.assertFalse(sub.is_active)

    def test_is_not_active_for_past_due(self):
        sub = Subscription.objects.create(
            tenant=self.tenant, plan=self.plan, status="past_due"
        )
        self.assertFalse(sub.is_active)


class APIKeyModelTest(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_create_api_key(self):
        key = APIKey.objects.create(workspace=self.workspace, name="My App")
        self.assertEqual(key.name, "My App")
        self.assertTrue(key.active)
        self.assertTrue(len(key.key) > 20)

    def test_key_auto_generated(self):
        key = APIKey.objects.create(workspace=self.workspace, name="Test")
        self.assertIsNotNone(key.key)
        self.assertTrue(len(key.key) > 0)

    def test_key_unique(self):
        key1 = APIKey.objects.create(workspace=self.workspace, name="Key 1")
        key2 = APIKey.objects.create(workspace=self.workspace, name="Key 2")
        self.assertNotEqual(key1.key, key2.key)

    def test_str_representation(self):
        key = APIKey.objects.create(workspace=self.workspace, name="My App")
        self.assertIn("My App", str(key))
        self.assertIn("...", str(key))

    def test_mark_used(self):
        key = APIKey.objects.create(workspace=self.workspace, name="Test")
        self.assertIsNone(key.last_used_at)
        key.mark_used()
        key.refresh_from_db()
        self.assertIsNotNone(key.last_used_at)
