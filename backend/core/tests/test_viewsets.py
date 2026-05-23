from django.test import TestCase, RequestFactory

from rest_framework import serializers, status
from rest_framework.test import force_authenticate
from rest_framework.viewsets import ModelViewSet

from accounts.models import User
from core.tests.factories import create_user_with_tenant
from core.viewsets import WorkspaceViewSetMixin
from products.models import Category
from tenants.middleware import TenantMiddleware
from tenants.models import Tenant


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ["id", "workspace"]
        read_only_fields = ["workspace"]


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
        self.user_a = create_user_with_tenant(
            tenant=self.tenant_a,
            username="user_a", password="test",
            active_workspace=self.workspace_a,
        )
        self.user_b = create_user_with_tenant(
            tenant=self.tenant_b,
            username="user_b", password="test",
            active_workspace=self.workspace_b,
        )
        self.user_no_workspace = User.objects.create_user(
            username="no_workspace", password="test"
        )
        self.staff_user = User.objects.create_user(
            username="staff", password="test", is_staff=True
        )
        self.cat_a1 = Category.objects.create(workspace=self.workspace_a)
        self.cat_a2 = Category.objects.create(workspace=self.workspace_a)
        self.cat_b1 = Category.objects.create(workspace=self.workspace_b)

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
        response = view(self._make_request("get", self.user_a))
        self.assertEqual(response.status_code, 200)
        ids = {item["id"] for item in response.data}
        self.assertEqual(ids, {str(self.cat_a1.id), str(self.cat_a2.id)})

    def test_workspace_b_sees_only_own_data(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request("get", self.user_b))
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["id"], str(self.cat_b1.id))

    def test_create_auto_sets_workspace(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        response = view(self._make_request("post", self.user_a, data={}))
        self.assertEqual(response.status_code, 201)
        cat = Category.objects.get(pk=response.data["id"])
        self.assertEqual(cat.workspace, self.workspace_a)

    def test_user_without_workspace_gets_403_on_list(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request("get", self.user_no_workspace))
        self.assertEqual(response.status_code, 403)

    def test_user_without_workspace_gets_403_on_create(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        response = view(self._make_request("post", self.user_no_workspace, data={}))
        self.assertEqual(response.status_code, 403)

    def test_staff_sees_all_workspaces(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request("get", self.staff_user))
        self.assertEqual(len(response.data), 3)

    def test_staff_filters_by_workspace_query_param(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request(
            "get", self.staff_user, query_params={"workspace": self.workspace_a.id},
        ))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 2)

    def test_staff_create_with_workspace_param(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        response = view(self._make_request(
            "post", self.staff_user, data={},
            query_params={"workspace": self.workspace_a.id},
        ))
        self.assertEqual(response.status_code, 201)

    def test_staff_create_without_workspace_param_returns_400(self):
        view = WorkspaceCategoryViewSet.as_view({"post": "create"})
        response = view(self._make_request("post", self.staff_user, data={}))
        self.assertEqual(response.status_code, 400)

    def test_staff_invalid_workspace_param_returns_400(self):
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request(
            "get", self.staff_user, query_params={"workspace": 99999},
        ))
        self.assertEqual(response.status_code, 400)

    def test_member_can_pin_listing_to_their_workspace_via_query_param(self):
        # Non-staff user with membership at workspace A. Default would
        # filter by their active_workspace; ?workspace= acts as override
        # but must point to a workspace they actually belong to.
        from tenants.models import WorkspaceMembership
        WorkspaceMembership.objects.create(user=self.user_a, workspace=self.workspace_a, role="admin")
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request(
            "get", self.user_a, query_params={"workspace": self.workspace_a.id},
        ))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 2)

    def test_member_pinning_to_foreign_workspace_returns_400(self):
        # user_a only has access to workspace A; passing workspace_b's id
        # must not leak rows from B (or any other workspace).
        from tenants.models import WorkspaceMembership
        WorkspaceMembership.objects.create(user=self.user_a, workspace=self.workspace_a, role="admin")
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request(
            "get", self.user_a, query_params={"workspace": self.workspace_b.id},
        ))
        self.assertEqual(response.status_code, 400)
        self.assertIn("workspace", response.data)

    def test_tenant_owner_can_pin_to_any_workspace_in_their_tenant(self):
        # Tenant owner has implicit access to every workspace of their
        # tenant — no membership row required.
        owner = create_user_with_tenant(
            tenant=self.tenant_a, is_owner=True,
            username="owner", password="x",
            active_workspace=self.workspace_a,
        )
        view = WorkspaceCategoryViewSet.as_view({"get": "list"})
        response = view(self._make_request(
            "get", owner, query_params={"workspace": self.workspace_a.id},
        ))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 2)
