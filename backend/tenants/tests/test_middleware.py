from django.test import TestCase, RequestFactory
from django.contrib.auth.models import AnonymousUser, User

from tenants.middleware import TenantMiddleware


class TenantMiddlewareTest(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.middleware = TenantMiddleware(lambda request: request)

    def test_anonymous_user_has_no_tenant(self):
        request = self.factory.get("/")
        request.user = AnonymousUser()
        response = self.middleware(request)
        self.assertIsNone(response.tenant)

    def test_authenticated_user_without_tenant_attr(self):
        user = User.objects.create_user(username="testuser", password="testpass")
        request = self.factory.get("/")
        request.user = user
        response = self.middleware(request)
        self.assertIsNone(response.tenant)
