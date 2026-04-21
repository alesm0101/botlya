from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from pages.models import Page
from services.models import Service
from tenants.models import Tenant, Workspace

from .serializers import (
    PublicPageListSerializer,
    PublicPageSerializer,
    PublicServiceDetailSerializer,
    PublicServiceListSerializer,
)


def _get_workspace(tenant_slug, workspace_slug):
    tenant = get_object_or_404(Tenant, slug=tenant_slug, active=True)
    return get_object_or_404(Workspace, tenant=tenant, slug=workspace_slug, active=True)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
    ],
    responses={
        200: PublicServiceListSerializer(many=True),
        404: OpenApiResponse(description="Tenant or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_services_list(request, tenant_slug, workspace_slug, locale=None):
    """List active services for a workspace (public, no auth required)."""
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    services = (
        Service.objects.filter(workspace=workspace, status="active", locale=effective_locale)
        .select_related("category")
        .order_by("name")
    )
    serializer = PublicServiceListSerializer(services, many=True)
    return Response(serializer.data)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={
        200: PublicServiceDetailSerializer,
        404: OpenApiResponse(description="Service, tenant, or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_service_detail(request, tenant_slug, workspace_slug, slug, locale=None):
    """Retrieve a single active service by slug (public, no auth required)."""
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    service = get_object_or_404(
        Service.objects.select_related("category"),
        workspace=workspace,
        slug=slug,
        status="active",
        locale=effective_locale,
    )
    serializer = PublicServiceDetailSerializer(service)
    return Response(serializer.data)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={200: OpenApiResponse(description="List of available translations")},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_service_translations(request, tenant_slug, workspace_slug, slug):
    """List available locale versions of a service (for hreflang tags)."""
    workspace = _get_workspace(tenant_slug, workspace_slug)
    service = get_object_or_404(Service, workspace=workspace, slug=slug, status="active")
    siblings = (
        Service.objects.filter(
            workspace=workspace,
            translation_group=service.translation_group,
            status="active",
        )
        .values("locale", "slug")
    )
    return Response(list(siblings))


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
    ],
    responses={
        200: PublicPageListSerializer(many=True),
        404: OpenApiResponse(description="Tenant or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_pages_list(request, tenant_slug, workspace_slug, locale=None):
    """List active content pages for a workspace (public, no auth required).

    Only returns `type="page"` pages. Service landing pages (type="service")
    are fetched via the /services/<slug>/ detail endpoint.
    """
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    pages = (
        Page.objects.filter(
            workspace=workspace, status="active",
            locale=effective_locale, type="page",
        )
        .select_related("parent")
        .order_by("order", "title")
    )
    serializer = PublicPageListSerializer(pages, many=True)
    return Response(serializer.data)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="locale", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={
        200: PublicPageSerializer,
        404: OpenApiResponse(description="Page, tenant, or workspace not found"),
    },
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_page_detail(request, tenant_slug, workspace_slug, slug, locale=None):
    """Retrieve a single active content page by slug (public, no auth)."""
    workspace = _get_workspace(tenant_slug, workspace_slug)
    effective_locale = locale or workspace.default_locale
    page = get_object_or_404(
        Page.objects.select_related("parent", "linked_service").prefetch_related("blocks"),
        workspace=workspace,
        slug=slug,
        status="active",
        locale=effective_locale,
        type="page",
    )
    serializer = PublicPageSerializer(page)
    return Response(serializer.data)


@extend_schema(
    tags=["Public"],
    parameters=[
        OpenApiParameter(name="tenant_slug", location="path", type=str),
        OpenApiParameter(name="workspace_slug", location="path", type=str),
        OpenApiParameter(name="slug", location="path", type=str),
    ],
    responses={200: OpenApiResponse(description="List of available translations")},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def public_page_translations(request, tenant_slug, workspace_slug, slug):
    """List available locale versions of a page (for hreflang tags)."""
    workspace = _get_workspace(tenant_slug, workspace_slug)
    page = get_object_or_404(Page, workspace=workspace, slug=slug, status="active")
    siblings = (
        Page.objects.filter(
            workspace=workspace,
            translation_group=page.translation_group,
            status="active",
        )
        .values("locale", "slug")
    )
    return Response(list(siblings))
