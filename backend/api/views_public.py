from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from services.models import Service
from tenants.models import Tenant, Workspace

from .serializers import PublicServiceDetailSerializer, PublicServiceListSerializer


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
        Service.objects.select_related("category").prefetch_related("blocks"),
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
