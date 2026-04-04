from django.test import TestCase, RequestFactory

from billing.authentication import APIKeyAuthentication
from billing.models import APIKey
from tenants.models import Tenant


class APIKeyAuthenticationTest(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.auth = APIKeyAuthentication()
        self.tenant = Tenant.objects.create(name="Acme Corp")
        self.workspace = self.tenant.tenants_workspace_set.first()
        self.api_key = APIKey.objects.create(workspace=self.workspace, name="Test Key")

    def test_valid_api_key(self):
        request = self.factory.get("/", HTTP_AUTHORIZATION=f"Bearer {self.api_key.key}")
        result = self.auth.authenticate(request)
        self.assertIsNotNone(result)
        self.assertEqual(result[1], self.api_key)
        self.assertEqual(request.tenant, self.tenant)

    def test_invalid_api_key(self):
        request = self.factory.get("/", HTTP_AUTHORIZATION="Bearer invalid-key")
        from rest_framework.exceptions import AuthenticationFailed
        with self.assertRaises(AuthenticationFailed):
            self.auth.authenticate(request)

    def test_inactive_api_key(self):
        self.api_key.active = False
        self.api_key.save()
        request = self.factory.get("/", HTTP_AUTHORIZATION=f"Bearer {self.api_key.key}")
        from rest_framework.exceptions import AuthenticationFailed
        with self.assertRaises(AuthenticationFailed):
            self.auth.authenticate(request)

    def test_no_auth_header_returns_none(self):
        request = self.factory.get("/")
        result = self.auth.authenticate(request)
        self.assertIsNone(result)

    def test_wrong_auth_scheme_returns_none(self):
        request = self.factory.get("/", HTTP_AUTHORIZATION="Token some-token")
        result = self.auth.authenticate(request)
        self.assertIsNone(result)

    def test_marks_last_used(self):
        request = self.factory.get("/", HTTP_AUTHORIZATION=f"Bearer {self.api_key.key}")
        self.auth.authenticate(request)
        self.api_key.refresh_from_db()
        self.assertIsNotNone(self.api_key.last_used_at)
