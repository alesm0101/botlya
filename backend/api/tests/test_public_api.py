from decimal import Decimal

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from services.models import Service, ServiceCategory
from tenants.models import Tenant


class PublicServicesAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.base_url = f"/api/public/{self.tenant.slug}/{self.workspace.slug}/services/"

        self.category = ServiceCategory.objects.create(
            workspace=self.workspace, name="Hair"
        )
        self.active_service = Service.objects.create(
            workspace=self.workspace,
            name="Haircut",
            duration_minutes=30,
            price=Decimal("25.00"),
            status="active",
            category=self.category,
        )
        self.draft_service = Service.objects.create(
            workspace=self.workspace, name="Draft Service",
            duration_minutes=60, status="draft",
        )
        self.archived_service = Service.objects.create(
            workspace=self.workspace, name="Old Service",
            duration_minutes=45, status="archived",
        )

    def test_list_returns_only_active(self):
        res = self.client.get(self.base_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        names = [s["name"] for s in res.json()]
        self.assertIn("Haircut", names)
        self.assertNotIn("Draft Service", names)
        self.assertNotIn("Old Service", names)

    def test_list_includes_category_name(self):
        res = self.client.get(self.base_url)
        service = res.json()[0]
        self.assertEqual(service["category_name"], "Hair")

    def test_list_does_not_leak_internal_fields(self):
        res = self.client.get(self.base_url)
        service = res.json()[0]
        self.assertNotIn("workspace", service)
        self.assertNotIn("status", service)
        self.assertNotIn("auto_confirm", service)

    def test_detail_returns_service_without_blocks(self):
        url = f"{self.base_url}haircut/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()
        self.assertEqual(body["name"], "Haircut")
        self.assertIn("landing_page_id", body)
        self.assertNotIn("blocks", body)
        self.assertNotIn("meta_title", body)
        self.assertNotIn("meta_description", body)

    def test_detail_404_for_draft(self):
        url = f"{self.base_url}draft-service/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_detail_404_for_archived(self):
        url = f"{self.base_url}old-service/"
        res = self.client.get(url)
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_404_for_invalid_tenant(self):
        res = self.client.get("/api/public/nonexistent/default/services/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_404_for_invalid_workspace(self):
        res = self.client.get(f"/api/public/{self.tenant.slug}/nonexistent/services/")
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_workspace_isolation(self):
        tenant_b = Tenant.objects.create(name="Other Corp")
        workspace_b = tenant_b.tenants_workspace_set.first()
        Service.objects.create(
            workspace=workspace_b, name="Other Service",
            duration_minutes=30, status="active",
        )
        res = self.client.get(self.base_url)
        names = [s["name"] for s in res.json()]
        self.assertNotIn("Other Service", names)

    def test_no_auth_required(self):
        self.client.logout()
        res = self.client.get(self.base_url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
