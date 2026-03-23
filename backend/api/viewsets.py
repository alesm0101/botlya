from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet

from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory
from core.permissions import IsTenantAdmin, IsTenantEditor, IsTenantViewer
from core.viewsets import TenantViewSetMixin
from pages.models import Page, PageBlock
from products.models import Category, Product, ProductImage

from .serializers import (
    APIKeySerializer,
    CategorySerializer,
    PageBlockSerializer,
    PageSerializer,
    PlanSerializer,
    PostCategorySerializer,
    PostSerializer,
    ProductImageSerializer,
    ProductSerializer,
    SubscriptionSerializer,
)


class TenantPermissionMixin:
    """
    Assigns permissions based on HTTP method:
    - Read: IsTenantViewer
    - Create/Update: IsTenantEditor
    - Delete: IsTenantAdmin
    """

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsTenantViewer()]
        if self.action in ("create", "update", "partial_update"):
            return [IsTenantEditor()]
        if self.action == "destroy":
            return [IsTenantAdmin()]
        return [IsTenantViewer()]


# Products

class CategoryViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer


class ProductViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer


class ProductImageViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = ProductImageSerializer
    pagination_class = None

    def get_queryset(self):
        qs = ProductImage.objects.filter(product_id=self.kwargs["product_pk"])
        tenant = getattr(self.request, "tenant", None)
        if tenant is not None:
            return qs.filter(product__tenant=tenant)
        if self.request.user and self.request.user.is_staff:
            tenant_id = self.request.query_params.get("tenant")
            if tenant_id:
                return qs.filter(product__tenant_id=tenant_id)
            return qs
        return qs.none()

    def perform_create(self, serializer):
        tenant = getattr(self.request, "tenant", None)
        filters = {"pk": self.kwargs["product_pk"]}
        if tenant is not None:
            filters["tenant"] = tenant
        elif self.request.user and self.request.user.is_staff:
            tenant_id = self.request.query_params.get("tenant")
            if tenant_id:
                filters["tenant_id"] = tenant_id
        product = Product.objects.get(**filters)
        serializer.save(product=product)


# Pages

class PageViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = Page.objects.all()
    serializer_class = PageSerializer


class PageBlockViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = PageBlockSerializer
    pagination_class = None

    def get_queryset(self):
        qs = PageBlock.objects.filter(page_id=self.kwargs["page_pk"])
        tenant = getattr(self.request, "tenant", None)
        if tenant is not None:
            return qs.filter(page__tenant=tenant)
        if self.request.user and self.request.user.is_staff:
            tenant_id = self.request.query_params.get("tenant")
            if tenant_id:
                return qs.filter(page__tenant_id=tenant_id)
            return qs
        return qs.none()

    def perform_create(self, serializer):
        tenant = getattr(self.request, "tenant", None)
        filters = {"pk": self.kwargs["page_pk"]}
        if tenant is not None:
            filters["tenant"] = tenant
        elif self.request.user and self.request.user.is_staff:
            tenant_id = self.request.query_params.get("tenant")
            if tenant_id:
                filters["tenant_id"] = tenant_id
        page = Page.objects.get(**filters)
        serializer.save(page=page)


# Blog

class PostCategoryViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = PostCategory.objects.all()
    serializer_class = PostCategorySerializer


class PostViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = Post.objects.all()
    serializer_class = PostSerializer

    def perform_create(self, serializer):
        from core.viewsets import _resolve_tenant
        from rest_framework.exceptions import ValidationError

        tenant, is_staff = _resolve_tenant(self.request)
        if tenant is None and is_staff:
            raise ValidationError({"tenant": "Staff users must provide ?tenant=<id> to create posts."})
        if tenant is None:
            raise PermissionDenied("You must belong to a tenant to create resources.")
        serializer.save(tenant=tenant, author=self.request.user)

    @action(detail=False, methods=["get"])
    def featured(self, request):
        posts = self.get_queryset().filter(status="published", featured=True)
        page = self.paginate_queryset(posts)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = self.get_serializer(posts, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=["get"])
    def latest(self, request):
        posts = self.get_queryset().filter(status="published").order_by("-published_at")[:10]
        serializer = self.get_serializer(posts, many=True)
        return Response(serializer.data)


# Billing

class PlanViewSet(ReadOnlyModelViewSet):
    queryset = Plan.objects.filter(active=True)
    serializer_class = PlanSerializer
    permission_classes = [AllowAny]
    pagination_class = None


class SubscriptionViewSet(TenantViewSetMixin, ReadOnlyModelViewSet):
    queryset = Subscription.objects.all()
    serializer_class = SubscriptionSerializer
    permission_classes = [IsTenantViewer]

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if tenant is None:
            if self.request.user and self.request.user.is_staff:
                return Subscription.objects.all()
            return Subscription.objects.none()
        return Subscription.objects.filter(tenant=tenant)


class APIKeyViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = APIKey.objects.all()
    serializer_class = APIKeySerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
