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


@extend_schema(
    tags=["Dashboard"],
    responses={
        200: inline_serializer(
            "DashboardStatsResponse",
            fields={
                "total_products": serializers.IntegerField(),
                "total_pages": serializers.IntegerField(),
                "published_posts": serializers.IntegerField(),
                "upcoming_appointments": serializers.IntegerField(),
            },
        ),
        403: OpenApiResponse(description="Not authenticated or no tenant"),
    },
)
@api_view(["GET"])
@permission_classes([IsTenantViewer])
def dashboard_stats_view(request):
    """Aggregated counts for the current workspace to populate the dashboard home."""
    workspace = getattr(request, "workspace", None)

    if workspace is None:
        return Response(
            {
                "total_products": 0,
                "total_pages": 0,
                "published_posts": 0,
                "upcoming_appointments": 0,
            }
        )

    now = timezone.now()
    return Response(
        {
            "total_products": Product.objects.filter(workspace=workspace).count(),
            "total_pages": Page.objects.filter(workspace=workspace).count(),
            "published_posts": Post.objects.filter(
                workspace=workspace, status="published"
            ).count(),
            "upcoming_appointments": Appointment.objects.filter(
                workspace=workspace, status="confirmed", starts_at__gte=now
            ).count(),
        }
    )
