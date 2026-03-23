from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularRedocView, SpectacularSwaggerView
from rest_framework.routers import DefaultRouter
from rest_framework_nested.routers import NestedDefaultRouter

from .viewsets import (
    CategoryViewSet,
    PageBlockViewSet,
    PageViewSet,
    PostCategoryViewSet,
    PostViewSet,
    ProductImageViewSet,
    ProductViewSet,
)

# Products
products_router = DefaultRouter()
products_router.register("categories", CategoryViewSet, basename="product-category")
products_router.register("", ProductViewSet, basename="product")

products_nested_router = NestedDefaultRouter(products_router, "", lookup="product")
products_nested_router.register("images", ProductImageViewSet, basename="product-image")

# Pages
pages_router = DefaultRouter()
pages_router.register("", PageViewSet, basename="page")

pages_nested_router = NestedDefaultRouter(pages_router, "", lookup="page")
pages_nested_router.register("blocks", PageBlockViewSet, basename="page-block")

# Blog
blog_router = DefaultRouter()
blog_router.register("categories", PostCategoryViewSet, basename="post-category")
blog_router.register("posts", PostViewSet, basename="post")

urlpatterns = [
    # Products
    path("products/", include(products_router.urls)),
    path("products/", include(products_nested_router.urls)),
    # Pages
    path("pages/", include(pages_router.urls)),
    path("pages/", include(pages_nested_router.urls)),
    # Blog
    path("blog/", include(blog_router.urls)),
    # Schema & Docs
    path("schema/", SpectacularAPIView.as_view(), name="schema"),
    path("docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("redoc/", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
]
