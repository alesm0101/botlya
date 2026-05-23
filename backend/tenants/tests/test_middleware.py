from django.test import TestCase, RequestFactory
from django.contrib.auth.models import AnonymousUser

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from tenants.middleware import TenantMiddleware
from tenants.models import Tenant


class TenantMiddlewareTest(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.middleware = TenantMiddleware(lambda request: request)
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()

    def test_anonymous_user_has_no_tenant(self):
        request = self.factory.get("/")
        request.user = AnonymousUser()
        response = self.middleware(request)
        self.assertIsNone(response.tenant)

    def test_authenticated_user_with_tenant(self):
        user = create_user_with_tenant(
            tenant=self.tenant,
            username="john", password="testpass123", active_workspace=self.workspace,
        )
        request = self.factory.get("/")
        request.user = user
        response = self.middleware(request)
        self.assertEqual(response.tenant, self.tenant)

    def test_authenticated_user_without_tenant(self):
        user = User.objects.create_user(username="admin", password="testpass123")
        request = self.factory.get("/")
        request.user = user
        response = self.middleware(request)
        self.assertIsNone(response.tenant)
