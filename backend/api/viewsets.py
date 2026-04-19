from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet

from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory
from bookings.models import Appointment, Availability, AvailabilityOverride
from bookings.slots import get_available_slots
from services.models import Service, ServiceCategory
from core.permissions import IsTenantAdmin, IsTenantEditor, IsTenantViewer
from core.translator import PAGE_BLOCK_TRANSLATABLE
from core.viewsets import TenantViewSetMixin, WorkspaceViewSetMixin
from pages.models import Page, PageBlock
from products.models import Category, Product, ProductImage
from tenants.models import Workspace

from .translate import perform_page_translate, perform_service_translate

from .serializers import (
    APIKeySerializer,
    AppointmentSerializer,
    AvailabilityOverrideSerializer,
    AvailabilitySerializer,
    CategorySerializer,
    PageBlockSerializer,
    PageSerializer,
    PlanSerializer,
    PostCategorySerializer,
    PostSerializer,
    PublicBookingSerializer,
    ServiceCategorySerializer,
    ServiceSerializer,
    ProductImageSerializer,
    ProductSerializer,
    SubscriptionSerializer,
    WorkspaceSerializer,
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


# Workspaces

class WorkspaceViewSet(ModelViewSet):
    """
    Lists workspaces of the authenticated user's tenant.
    Includes a `switch_active` action to change which workspace is active for the user.
    """

    serializer_class = WorkspaceSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if tenant is None:
            if self.request.user and self.request.user.is_staff:
                return Workspace.objects.all()
            return Workspace.objects.none()
        return Workspace.objects.filter(tenant=tenant, active=True)

    @action(methods=["post"], detail=True, url_path="activate")
    def activate(self, request, pk=None):
        workspace = self.get_object()
        request.user.workspace = workspace
        request.user.save(update_fields=["workspace"])
        return Response(self.get_serializer(workspace).data)


# Products

class CategoryViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer


class ProductViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer


class ProductImageViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = ProductImageSerializer
    pagination_class = None

    def get_queryset(self):
        qs = ProductImage.objects.filter(product_id=self.kwargs["product_pk"])
        workspace = getattr(self.request, "workspace", None)
        if workspace is not None:
            return qs.filter(product__workspace=workspace)
        if self.request.user and self.request.user.is_staff:
            workspace_id = self.request.query_params.get("workspace")
            if workspace_id:
                return qs.filter(product__workspace_id=workspace_id)
            return qs
        return qs.none()

    def perform_create(self, serializer):
        workspace = getattr(self.request, "workspace", None)
        filters = {"pk": self.kwargs["product_pk"]}
        if workspace is not None:
            filters["workspace"] = workspace
        elif self.request.user and self.request.user.is_staff:
            workspace_id = self.request.query_params.get("workspace")
            if workspace_id:
                filters["workspace_id"] = workspace_id
        product = Product.objects.get(**filters)
        serializer.save(product=product)


# Pages

class PageViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Page.objects.all()
    serializer_class = PageSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        # Locale filter only applies to list — detail/update/delete/custom actions
        # target a specific row by id and must work across locales.
        if self.action != "list":
            return qs
        locale = self.request.query_params.get("locale")
        if locale and locale != "all":
            qs = qs.filter(locale=locale)
        elif not locale:
            workspace = getattr(self.request, "workspace", None)
            if workspace and workspace.default_locale:
                qs = qs.filter(locale=workspace.default_locale)
        return qs

    def perform_create(self, serializer):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and is_staff:
            raise ValidationError({"workspace": "Staff users must provide ?workspace=<id> to create pages."})
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace to create resources.")

        kwargs = {"workspace": workspace}
        linked_service = serializer.validated_data.get("linked_service")
        page_type = serializer.validated_data.get("type", "page")
        # When creating a type=service landing whose linked_service has sibling
        # services with an existing landing, inherit that landing's
        # translation_group so LocaleSwitcher sees them as translations.
        if (
            page_type == "service"
            and linked_service is not None
            and "translation_group" not in self.request.data
        ):
            sibling_landing = (
                Page.objects.filter(
                    workspace=workspace,
                    type="service",
                    linked_service__workspace=workspace,
                    linked_service__translation_group=linked_service.translation_group,
                )
                .exclude(linked_service=linked_service)
                .order_by("created_at")
                .first()
            )
            if sibling_landing is not None:
                kwargs["translation_group"] = sibling_landing.translation_group

        serializer.save(**kwargs)

    def perform_destroy(self, instance):
        instance.soft_delete()

    @action(methods=["post"], detail=True)
    def restore(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        page = Page.all_objects.filter(
            pk=pk, workspace=workspace, deleted_at__isnull=False,
        ).first()
        if page is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        page.restore()
        return Response(self.get_serializer(page).data)

    @action(methods=["get"], detail=True, url_path="translations")
    def translations(self, request, pk=None):
        page = self.get_object()
        siblings = Page.objects.filter(
            workspace=page.workspace, translation_group=page.translation_group,
        ).values("id", "locale", "title", "slug")
        return Response(list(siblings))

    @action(methods=["post"], detail=True, url_path="translate")
    def translate(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        source = Page.objects.filter(workspace=workspace, pk=pk).first()
        if source is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return perform_page_translate(request=request, source=source)


class PageBlockViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = PageBlockSerializer
    pagination_class = None

    def get_queryset(self):
        qs = PageBlock.objects.filter(page_id=self.kwargs["page_pk"])
        workspace = getattr(self.request, "workspace", None)
        if workspace is not None:
            return qs.filter(page__workspace=workspace)
        if self.request.user and self.request.user.is_staff:
            workspace_id = self.request.query_params.get("workspace")
            if workspace_id:
                return qs.filter(page__workspace_id=workspace_id)
            return qs
        return qs.none()

    def _get_page(self):
        workspace = getattr(self.request, "workspace", None)
        filters = {"pk": self.kwargs["page_pk"]}
        if workspace is not None:
            filters["workspace"] = workspace
        elif self.request.user and self.request.user.is_staff:
            workspace_id = self.request.query_params.get("workspace")
            if workspace_id:
                filters["workspace_id"] = workspace_id
        return Page.objects.get(**filters)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        try:
            context["page_instance"] = self._get_page()
        except Page.DoesNotExist:
            pass
        return context

    def perform_create(self, serializer):
        serializer.save(page=self._get_page())


# Blog

class PostCategoryViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = PostCategory.objects.all()
    serializer_class = PostCategorySerializer


class PostViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Post.objects.all()
    serializer_class = PostSerializer

    def perform_create(self, serializer):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and is_staff:
            raise ValidationError({"workspace": "Staff users must provide ?workspace=<id> to create posts."})
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace to create resources.")
        serializer.save(workspace=workspace, author=self.request.user)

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


class APIKeyViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = APIKey.objects.all()
    serializer_class = APIKeySerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]


# Services

class ServiceCategoryViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = ServiceCategory.objects.all()
    serializer_class = ServiceCategorySerializer
    pagination_class = None


class ServiceViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Service.objects.all()
    serializer_class = ServiceSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        # Locale filter only applies to list — detail/update/delete/custom actions
        # target a specific row by id and must work across locales.
        if self.action != "list":
            return qs
        locale = self.request.query_params.get("locale")
        if locale and locale != "all":
            qs = qs.filter(locale=locale)
        elif not locale:
            workspace = getattr(self.request, "workspace", None)
            if workspace and workspace.default_locale:
                qs = qs.filter(locale=workspace.default_locale)
        return qs

    @action(detail=True, methods=["get"], permission_classes=[AllowAny])
    def slots(self, request, pk=None):
        service = self.get_object()
        date_str = request.query_params.get("date")
        if not date_str:
            raise ValidationError({"date": "This query parameter is required (YYYY-MM-DD)."})
        from datetime import date as date_type
        try:
            date = date_type.fromisoformat(date_str)
        except ValueError:
            raise ValidationError({"date": "Invalid date format. Use YYYY-MM-DD."})
        slots = get_available_slots(service, date)
        return Response(slots)

    @action(methods=["get"], detail=True, url_path="translations")
    def translations(self, request, pk=None):
        service = self.get_object()
        siblings = Service.objects.filter(
            workspace=service.workspace, translation_group=service.translation_group,
        ).values("id", "locale", "name", "slug")
        return Response(list(siblings))

    @action(methods=["post"], detail=True, url_path="translate")
    def translate(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        source = Service.objects.filter(workspace=workspace, pk=pk).first()
        if source is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return perform_service_translate(request=request, source=source)


# Bookings

class AvailabilityViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = AvailabilitySerializer
    pagination_class = None

    def get_queryset(self):
        qs = Availability.objects.filter(service_id=self.kwargs["service_pk"])
        workspace = getattr(self.request, "workspace", None)
        if workspace is not None:
            return qs.filter(service__workspace=workspace)
        if self.request.user and self.request.user.is_staff:
            return qs
        return qs.none()

    def perform_create(self, serializer):
        workspace = getattr(self.request, "workspace", None)
        filters = {"pk": self.kwargs["service_pk"]}
        if workspace is not None:
            filters["workspace"] = workspace
        service = Service.objects.get(**filters)
        serializer.save(service=service)


class AvailabilityOverrideViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = AvailabilityOverrideSerializer
    pagination_class = None

    def get_queryset(self):
        qs = AvailabilityOverride.objects.filter(service_id=self.kwargs["service_pk"])
        workspace = getattr(self.request, "workspace", None)
        if workspace is not None:
            return qs.filter(service__workspace=workspace)
        if self.request.user and self.request.user.is_staff:
            return qs
        return qs.none()

    def perform_create(self, serializer):
        workspace = getattr(self.request, "workspace", None)
        filters = {"pk": self.kwargs["service_pk"]}
        if workspace is not None:
            filters["workspace"] = workspace
        service = Service.objects.get(**filters)
        serializer.save(service=service)


class AppointmentViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Appointment.objects.all()
    serializer_class = AppointmentSerializer
    http_method_names = ["get", "patch", "delete", "head", "options"]


class PublicBookingViewSet(ModelViewSet):
    """Public endpoint for creating bookings via API key."""
    serializer_class = PublicBookingSerializer
    permission_classes = [AllowAny]
    http_method_names = ["post"]

    def create(self, request, *args, **kwargs):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("API key authentication required for public booking.")
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        service = serializer.validated_data["service"]
        if service.workspace != workspace:
            raise PermissionDenied("Service does not belong to this workspace.")

        from datetime import timedelta
        starts_at = serializer.validated_data["starts_at"]
        ends_at = starts_at + timedelta(minutes=service.duration_minutes)

        # Check capacity
        overlapping = Appointment.objects.filter(
            service=service,
            starts_at__lt=ends_at,
            ends_at__gt=starts_at,
            status__in=("pending", "confirmed"),
        ).count()
        if overlapping >= service.capacity:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({"starts_at": "This time slot is no longer available."})

        initial_status = "confirmed" if service.auto_confirm else "pending"
        serializer.save(
            workspace=workspace,
            ends_at=ends_at,
            status=initial_status,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)
