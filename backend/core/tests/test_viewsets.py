from django.test import TestCase, RequestFactory

from rest_framework import serializers, status
from rest_framework.test import force_authenticate
from rest_framework.viewsets import ModelViewSet

from accounts.models import User
from core.viewsets import WorkspaceViewSetMixin
from products.models import Category
from tenants.middleware import TenantMiddleware
from tenants.models import Tenant


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "name", "slug"]


class WorkspaceCategoryViewSet(WorkspaceViewSetMixin, ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    pagination_class = None


class WorkspaceViewSetMixinTest(TestCase):
    def setUp(self):
        self.factory = RequestFactory()
        self.middleware = TenantMiddleware(lambda request: request)
        self.tenant_a = Tenant.objects.create(name="Tenant A")
        self.workspace_a = self.tenant_a.tenants_workspace_set.first()
        self.tenant_b = Tenant.objects.create(name="Tenant B")
        self.workspace_b = self.tenant_b.tenants_workspace_set.first()
        self.user_a = User.objects.create_user(
            username="user_a", password="test",
            tenant=self.tenant_a, workspace=self.workspace_a,
        )
        self.user_b = User.objects.create_user(
            username="user_b", password="test",
            tenant=self.tenant_b, workspace=self.workspace_b,
        )
        self.user_no_workspace = User.objects.create_user(
            username="no_workspace", password="test"
        )
        self.staff_user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        Category.objects.create(workspace=self.workspace_a, name="Cat A1")
        Category.objects.create(workspace=self.workspace_a, name="Cat A2")
        Category.objects.create(workspace=self.workspace_b, name="Cat B1")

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

    def test_queryset_filtered_by_workspace(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.user_a)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 2)
        names = [item["name"] for item in response.data]
        self.assertIn("Cat A1", names)
        self.assertIn("Cat A2", names)
        self.assertNotIn("Cat B1", names)

    def test_workspace_b_sees_only_own_data(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.user_b)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["name"], "Cat B1")

    def test_create_auto_sets_workspace(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        request = self._make_request("post", self.user_a, data={"name": "New Cat"})
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        category = Category.objects.get(name="New Cat")
        self.assertEqual(category.workspace, self.workspace_a)

    def test_user_without_workspace_gets_403_on_list(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.user_no_workspace)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_user_without_workspace_gets_403_on_create(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        request = self._make_request("post", self.user_no_workspace, data={"name": "Fail"})
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    # Staff bypass tests

    def test_staff_sees_all_workspaces(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        request = self._make_request("get", self.staff_user)
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 3)

    def test_staff_filters_by_workspace_query_param(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        request = self._make_request(
            "get", self.staff_user, query_params={"workspace": self.workspace_a.id}
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 2)
        names = [item["name"] for item in response.data]
        self.assertIn("Cat A1", names)
        self.assertNotIn("Cat B1", names)

    def test_staff_create_with_workspace_param(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        request = self._make_request(
            "post", self.staff_user,
            data={"name": "Staff Cat"},
            query_params={"workspace": self.workspace_a.id},
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        category = Category.objects.get(name="Staff Cat")
        self.assertEqual(category.workspace, self.workspace_a)

    def test_staff_create_without_workspace_param_returns_400(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        request = self._make_request(
            "post", self.staff_user, data={"name": "Fail"}
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_staff_invalid_workspace_param_returns_400(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        request = self._make_request(
            "get", self.staff_user, query_params={"workspace": 99999}
        )
        response = view(request)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
