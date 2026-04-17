from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import User
from blog.models import Post
from bookings.models import Appointment
from services.models import Service
from pages.models import Page
from products.models import Product
from tenants.models import Tenant, Workspace


class DashboardStatsAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a = self.tenant_a.tenants_workspace_set.first()

        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()

        self.user_a = User.objects.create_user(
            username="user_a",
            password="test",
            tenant=self.tenant_a,
            workspace=self.workspace_a,
            role="admin",
        )
        self.user_b = User.objects.create_user(
            username="user_b",
            password="test",
            tenant=self.tenant_b,
            workspace=self.workspace_b,
            role="admin",
        )
        self.user_no_tenant = User.objects.create_user(
            username="loner", password="test", role="viewer"
        )

        # Workspace A content
        Product.objects.create(workspace=self.workspace_a, name="P1", price=10, status="active")
        Product.objects.create(workspace=self.workspace_a, name="P2", price=20, status="draft")
        Page.objects.create(workspace=self.workspace_a, title="Home", status="active")
        Page.objects.create(workspace=self.workspace_a, title="Draft", status="draft")

        Post.objects.create(
            workspace=self.workspace_a, title="Published", content="x", status="published"
        )
        Post.objects.create(
            workspace=self.workspace_a, title="Draft", content="x", status="draft"
        )
        Post.objects.create(
            workspace=self.workspace_a, title="Scheduled", content="x", status="scheduled"
        )

        service_a = Service.objects.create(
            workspace=self.workspace_a, name="Service A", duration_minutes=30
        )
        now = timezone.now()
        Appointment.objects.create(
            workspace=self.workspace_a,
            service=service_a,
            customer_name="Future",
            starts_at=now + timedelta(days=1),
            ends_at=now + timedelta(days=1, minutes=30),
            status="confirmed",
        )
        Appointment.objects.create(
            workspace=self.workspace_a,
            service=service_a,
            customer_name="Past",
            starts_at=now - timedelta(days=1),
            ends_at=now - timedelta(days=1) + timedelta(minutes=30),
            status="confirmed",
        )
        Appointment.objects.create(
            workspace=self.workspace_a,
            service=service_a,
            customer_name="Pending",
            starts_at=now + timedelta(days=2),
            ends_at=now + timedelta(days=2, minutes=30),
            status="pending",
        )

        # Workspace B content (should not leak)
        Product.objects.create(workspace=self.workspace_b, name="Other", price=5, status="active")
        Page.objects.create(workspace=self.workspace_b, title="Other", status="active")
        Post.objects.create(
            workspace=self.workspace_b, title="Other", content="x", status="published"
        )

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
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertEqual(body["products"], {"published": 1, "draft": 1})
        self.assertEqual(body["pages"], {"published": 1, "draft": 1})
        # Posts: 1 published, draft+scheduled = 2
        self.assertEqual(body["posts"], {"published": 1, "draft": 2})
        # Appointments: 1 upcoming confirmed, 1 pending
        self.assertEqual(body["appointments"], {"published": 1, "draft": 1})

    def test_workspace_isolation(self):
        self.login(self.user_b)
        res = self.client.get("/api/dashboard/stats/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertEqual(body["products"], {"published": 1, "draft": 0})
        self.assertEqual(body["pages"], {"published": 1, "draft": 0})
        self.assertEqual(body["posts"], {"published": 1, "draft": 0})
        self.assertEqual(body["appointments"], {"published": 0, "draft": 0})

    def test_recent_activity_returns_workspace_items(self):
        self.login(self.user_a)
        res = self.client.get("/api/dashboard/stats/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        activity = res.json()["recent_activity"]
        self.assertGreater(len(activity), 0)
        # Only items from workspace A — workspace B's "Other" never appears
        titles = {item["title"] for item in activity}
        self.assertNotIn("Other", titles)
        # All activity types present in the response are valid
        valid_types = {"page", "product", "post", "service", "appointment"}
        types = {item["type"] for item in activity}
        self.assertTrue(types.issubset(valid_types))
        # Sorted by created_at desc
        timestamps = [item["created_at"] for item in activity]
        self.assertEqual(timestamps, sorted(timestamps, reverse=True))
