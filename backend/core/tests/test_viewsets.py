from django.test import TestCase, RequestFactory

from rest_framework import serializers, status
from rest_framework.test import force_authenticate
from rest_framework.viewsets import ModelViewSet

from accounts.models import User
from core.viewsets import TenantViewSetMixin
from products.models import Category
from tenants.middleware import TenantMiddleware
from tenants.models import Tenant


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "slug"]


class TenantCategoryViewSet(TenantViewSetMixin, ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    pagination_class = None


class TenantViewSetMixinTest(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.middleware = TenantMiddleware(lambda request: request)
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.user_a = User.objects.create_user(
            username="user_a", password="test", tenant=self.tenant_a
        )
        self.user_b = User.objects.create_user(
            username="user_b", password="test", tenant=self.tenant_b
        )
        self.user_no_tenant = User.objects.create_user(
            username="no_tenant", password="test"
        )
        self.staff_user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        Category.objects.create(tenant=self.tenant_a, name="Cat A1")
        Category.objects.create(tenant=self.tenant_a, name="Cat A2")
        Category.objects.create(tenant=self.tenant_b, name="Cat B1")

    def _make_request(self, method, user, data=None, query_params=None):
        path = "/"
        if query_params:
            params = "&".join(f"{k}={v}" for k, v in query_params.items())
            path = f"/?{params}"
        if method == "get":
            request = self.factory.get(path)
        elif method == "post":
            request = self.factory.post(path, data=data, content_type="application/json")
        request.user = user
        self.middleware(request)
        force_authenticate(request, user=user)
        return request

    def test_queryset_filtered_by_tenant(self):
        view = TenantCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.user_a)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 2)
        names = [item["name"] for item in response.data]
        self.assertIn("Cat A1", names)
        self.assertIn("Cat A2", names)
        self.assertNotIn("Cat B1", names)

    def test_tenant_b_sees_only_own_data(self):
        view = TenantCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.user_b)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["name"], "Cat B1")

    def test_create_auto_sets_tenant(self):
        view = TenantCategoryViewSet.as_view({"post": "create"})
        request = self._make_request("post", self.user_a, data={"name": "New Cat"})
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        category = Category.objects.get(name="New Cat")
        self.assertEqual(category.tenant, self.tenant_a)

    def test_user_without_tenant_gets_403_on_list(self):
        view = TenantCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.user_no_tenant)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_user_without_tenant_gets_403_on_create(self):
        view = TenantCategoryViewSet.as_view({"post": "create"})
        request = self._make_request("post", self.user_no_tenant, data={"name": "Fail"})
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    # Staff bypass tests

    def test_staff_sees_all_tenants(self):
        view = TenantCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.staff_user)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 3)

    def test_staff_filters_by_tenant_query_param(self):
        view = TenantCategoryViewSet.as_view({"get": "list"})
        request = self._make_request(
            "get", self.staff_user, query_params={"tenant": self.tenant_a.id}
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 2)
        names = [item["name"] for item in response.data]
        self.assertIn("Cat A1", names)
        self.assertNotIn("Cat B1", names)

    def test_staff_create_with_tenant_param(self):
        view = TenantCategoryViewSet.as_view({"post": "create"})
        request = self._make_request(
            "post", self.staff_user,
            data={"name": "Staff Cat"},
            query_params={"tenant": self.tenant_a.id},
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        category = Category.objects.get(name="Staff Cat")
        self.assertEqual(category.tenant, self.tenant_a)

    def test_staff_create_without_tenant_param_returns_400(self):
        view = TenantCategoryViewSet.as_view({"post": "create"})
        request = self._make_request(
            "post", self.staff_user, data={"name": "Fail"}
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_staff_invalid_tenant_param_returns_400(self):
        view = TenantCategoryViewSet.as_view({"get": "list"})
        request = self._make_request(
            "get", self.staff_user, query_params={"tenant": 99999}
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
