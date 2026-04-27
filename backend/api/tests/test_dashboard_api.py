from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from blog.models import Post, PostTranslation
from bookings.models import Appointment
from core.tests.factories import create_user_with_membership
from services.models import Service, ServiceTranslation
from pages.models import Page, PageTranslation
from products.models import Product, ProductTranslation
from tenants.models import Tenant


class DashboardStatsAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a = self.tenant_a.tenants_workspace_set.first()
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()

        self.user_a = create_user_with_membership(
            workspace=self.workspace_a, role="admin",
            username="user_a", password="test", tenant=self.tenant_a,
        )
        self.user_b = create_user_with_membership(
            workspace=self.workspace_b, role="admin",
            username="user_b", password="test", tenant=self.tenant_b,
        )
        self.user_no_tenant = User.objects.create_user(
            username="loner", password="test",
        )

        # Workspace A content
        p1 = Product.objects.create(workspace=self.workspace_a, price=10, status="active")
        ProductTranslation.objects.create(product=p1, workspace=self.workspace_a, locale="es", slug="p1", name="P1")
        p2 = Product.objects.create(workspace=self.workspace_a, price=20, status="draft")
        ProductTranslation.objects.create(product=p2, workspace=self.workspace_a, locale="es", slug="p2", name="P2")

        pg1 = Page.objects.create(workspace=self.workspace_a, status="active")
        PageTranslation.objects.create(page=pg1, workspace=self.workspace_a, locale="es", slug="home", title="Home")
        pg2 = Page.objects.create(workspace=self.workspace_a, status="draft")
        PageTranslation.objects.create(page=pg2, workspace=self.workspace_a, locale="es", slug="draft", title="Draft")

        for status_val, slug, title in [
            ("published", "pub", "Published"),
            ("draft", "draft", "Draft"),
            ("scheduled", "sch", "Scheduled"),
        ]:
            po = Post.objects.create(workspace=self.workspace_a, status=status_val)
            PostTranslation.objects.create(
                post=po, workspace=self.workspace_a, locale="es",
                slug=slug, title=title, content="x",
            )

        service_a = Service.objects.create(workspace=self.workspace_a, duration_minutes=30)
        ServiceTranslation.objects.create(
            service=service_a, workspace=self.workspace_a, locale="es",
            slug="svca", name="Service A",
        )
        now = timezone.now()
        Appointment.objects.create(
            workspace=self.workspace_a, service=service_a,
            customer_name="Future", starts_at=now + timedelta(days=1),
            ends_at=now + timedelta(days=1, minutes=30), status="confirmed",
        )
        Appointment.objects.create(
            workspace=self.workspace_a, service=service_a,
            customer_name="Past", starts_at=now - timedelta(days=1),
            ends_at=now - timedelta(days=1) + timedelta(minutes=30), status="confirmed",
        )
        Appointment.objects.create(
            workspace=self.workspace_a, service=service_a,
            customer_name="Pending", starts_at=now + timedelta(days=2),
            ends_at=now + timedelta(days=2, minutes=30), status="pending",
        )

        # Workspace B content
        op = Product.objects.create(workspace=self.workspace_b, price=5, status="active")
        ProductTranslation.objects.create(product=op, workspace=self.workspace_b, locale="es", slug="o", name="Other")
        opg = Page.objects.create(workspace=self.workspace_b, status="active")
        PageTranslation.objects.create(page=opg, workspace=self.workspace_b, locale="es", slug="o", title="Other")
        opo = Post.objects.create(workspace=self.workspace_b, status="published")
        PostTranslation.objects.create(post=opo, workspace=self.workspace_b, locale="es", slug="o", title="Other", content="x")

    def login(self, user):
        self.client.logout()
        self.client.force_login(user)

    def test_anonymous_cannot_access(self):
        res = self.client.get("/api/dashboard/stats/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_user_without_tenant_cannot_access(self):
        self.login(self.user_no_tenant)
        res = self.client.get("/api/dashboard/stats/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_returns_workspace_scoped_breakdowns(self):
        self.login(self.user_a)
        res = self.client.get("/api/dashboard/stats/")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["products"], {"published": 1, "draft": 1})
        self.assertEqual(body["pages"], {"published": 1, "draft": 1})
        self.assertEqual(body["posts"], {"published": 1, "draft": 2})
        self.assertEqual(body["appointments"], {"published": 1, "draft": 1})

    def test_workspace_isolation(self):
        self.login(self.user_b)
        res = self.client.get("/api/dashboard/stats/")
        body = res.json()
        self.assertEqual(body["products"]["published"], 1)
        self.assertEqual(body["pages"]["published"], 1)

    def test_recent_activity_has_titles(self):
        self.login(self.user_a)
        res = self.client.get("/api/dashboard/stats/")
        activity = res.json()["recent_activity"]
        self.assertGreater(len(activity), 0)
        titles = [i["title"] for i in activity]
        self.assertNotIn("Other", titles)
