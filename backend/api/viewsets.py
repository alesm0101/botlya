from rest_framework import status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet

from blog.models import Post, PostCategory
from core.permissions import IsTenantAdmin, IsTenantEditor, IsTenantViewer
from core.viewsets import TenantViewSetMixin
from pages.models import Page, PageBlock
from products.models import Category, Product, ProductImage

from .serializers import (
    CategorySerializer,
    PageBlockSerializer,
    PageSerializer,
    PostCategorySerializer,
    PostSerializer,
    ProductImageSerializer,
    ProductSerializer,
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
        return ProductImage.objects.filter(
            product_id=self.kwargs["product_pk"],
            product__tenant=getattr(self.request, "tenant", None),
        )

    def perform_create(self, serializer):
        product = Product.objects.get(
            pk=self.kwargs["product_pk"],
            tenant=getattr(self.request, "tenant", None),
        )
        serializer.save(product=product)


# Pages

class PageViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = Page.objects.all()
    serializer_class = PageSerializer


class PageBlockViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = PageBlockSerializer
    pagination_class = None

    def get_queryset(self):
        return PageBlock.objects.filter(
            page_id=self.kwargs["page_pk"],
            page__tenant=getattr(self.request, "tenant", None),
        )

    def perform_create(self, serializer):
        page = Page.objects.get(
            pk=self.kwargs["page_pk"],
            tenant=getattr(self.request, "tenant", None),
        )
        serializer.save(page=page)


# Blog

class PostCategoryViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = PostCategory.objects.all()
    serializer_class = PostCategorySerializer


class PostViewSet(TenantPermissionMixin, TenantViewSetMixin, ModelViewSet):
    queryset = Post.objects.all()
    serializer_class = PostSerializer

    def perform_create(self, serializer):
        serializer.save(
            tenant=self.request.tenant,
            author=self.request.user,
        )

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
