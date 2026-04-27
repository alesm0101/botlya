from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from bookings.models import Appointment
from core.permissions import IsTenantViewer
from pages.models import Page
from blog.models import Post
from products.models import Product
from services.models import Service

ACTIVITY_LIMIT = 6


def _stat_breakdown(workspace):
    """Return primary (published/active) and secondary (draft/inactive) counts per entity."""
    now = timezone.now()
    return {
        "products": {
            "published": Product.objects.filter(workspace=workspace, status="active").count(),
            "draft": Product.objects.filter(workspace=workspace, status="draft").count(),
        },
        "pages": {
            "published": Page.objects.filter(workspace=workspace, status="active").count(),
            "draft": Page.objects.filter(workspace=workspace, status="draft").count(),
        },
        "posts": {
            "published": Post.objects.filter(workspace=workspace, status="published").count(),
            "draft": Post.objects.filter(workspace=workspace, status__in=["draft", "scheduled"]).count(),
        },
        "services": {
            "published": Service.objects.filter(workspace=workspace, status="active").count(),
            "draft": Service.objects.filter(workspace=workspace, status="draft").count(),
        },
        "appointments": {
            "published": Appointment.objects.filter(
                workspace=workspace, status="confirmed", starts_at__gte=now
            ).count(),
            "draft": Appointment.objects.filter(workspace=workspace, status="pending").count(),
        },
    }


def _primary_text(translations, default_locale, field):
    if not translations:
        return ""
    for t in translations:
        if t.locale == default_locale:
            return getattr(t, field, "") or ""
    return getattr(translations[0], field, "") or ""


def _build_activity(workspace):
    """Return the most recent create events across core content types."""
    default_locale = workspace.default_locale
    pages = (
        Page.objects.filter(workspace=workspace)
        .prefetch_related("translations")
        .order_by("-created_at")[:ACTIVITY_LIMIT]
    )
    products = (
        Product.objects.filter(workspace=workspace)
        .prefetch_related("translations")
        .order_by("-created_at")[:ACTIVITY_LIMIT]
    )
    posts = (
        Post.objects.filter(workspace=workspace)
        .prefetch_related("translations")
        .order_by("-created_at")[:ACTIVITY_LIMIT]
    )
    services = (
        Service.objects.filter(workspace=workspace)
        .prefetch_related("translations")
        .order_by("-created_at")[:ACTIVITY_LIMIT]
    )
    appointments = (
        Appointment.objects.filter(workspace=workspace)
        .select_related("service")
        .prefetch_related("service__translations")
        .order_by("-created_at")[:ACTIVITY_LIMIT]
    )

    items = []
    for page in pages:
        items.append({
            "type": "page",
            "title": _primary_text(list(page.translations.all()), default_locale, "title"),
            "created_at": page.created_at,
        })
    for product in products:
        items.append({
            "type": "product",
            "title": _primary_text(list(product.translations.all()), default_locale, "name"),
            "created_at": product.created_at,
        })
    for post in posts:
        items.append({
            "type": "post",
            "title": _primary_text(list(post.translations.all()), default_locale, "title"),
            "created_at": post.created_at,
        })
    for svc in services:
        items.append({
            "type": "service",
            "title": _primary_text(list(svc.translations.all()), default_locale, "name"),
            "created_at": svc.created_at,
        })
    for appt in appointments:
        svc_name = _primary_text(list(appt.service.translations.all()), default_locale, "name")
        items.append({
            "type": "appointment",
            "title": f"{svc_name} — {appt.customer_name}",
            "created_at": appt.created_at,
        })

    items.sort(key=lambda i: i["created_at"], reverse=True)
    return items[:ACTIVITY_LIMIT]


_stat_entry = inline_serializer(
    "DashboardStatEntry",
    fields={
        "published": serializers.IntegerField(),
        "draft": serializers.IntegerField(),
    },
)


@extend_schema(
    tags=["Dashboard"],
    responses={
        200: inline_serializer(
            "DashboardStatsResponse",
            fields={
                "products": _stat_entry,
                "pages": _stat_entry,
                "posts": _stat_entry,
                "services": _stat_entry,
                "appointments": _stat_entry,
                "recent_activity": serializers.ListField(
                    child=inline_serializer(
                        "DashboardActivityItem",
                        fields={
                            "type": serializers.CharField(),
                            "title": serializers.CharField(),
                            "created_at": serializers.DateTimeField(),
                        },
                    )
                ),
            },
        ),
        403: OpenApiResponse(description="Not authenticated or no tenant"),
    },
)
@api_view(["GET"])
@permission_classes([IsTenantViewer])
def dashboard_stats_view(request):
    """Aggregated counts and recent activity for the current workspace."""
    workspace = getattr(request, "workspace", None)

    empty = {"published": 0, "draft": 0}
    if workspace is None:
        return Response({
            "products": empty,
            "pages": empty,
            "posts": empty,
            "services": empty,
            "appointments": empty,
            "recent_activity": [],
        })

    return Response({
        **_stat_breakdown(workspace),
        "recent_activity": _build_activity(workspace),
    })
