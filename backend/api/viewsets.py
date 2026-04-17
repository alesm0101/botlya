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
from services.models import Service, ServiceBlock, ServiceCategory
from core.permissions import IsTenantAdmin, IsTenantEditor, IsTenantViewer
from core.viewsets import TenantViewSetMixin, WorkspaceViewSetMixin
from pages.models import Page, PageBlock
from products.models import Category, Product, ProductImage
from tenants.models import Workspace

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
    ServiceBlockSerializer,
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

class WorkspaceViewSet(ReadOnlyModelViewSet):
    """
    Lists workspaces of the authenticated user's tenant.
    Includes a `switch_active` action to change which workspace is active for the user.
    """

    serializer_class = WorkspaceSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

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
        locale = self.request.query_params.get("locale")
        if locale and locale != "all":
            qs = qs.filter(locale=locale)
        elif not locale:
            workspace = getattr(self.request, "workspace", None)
            if workspace and workspace.default_locale:
                qs = qs.filter(locale=workspace.default_locale)
        return qs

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

    @action(methods=["post"], detail=True, url_path="translate")
    def translate(self, request, pk=None):
        page = self.get_object()
        locale = request.data.get("locale")
        if not locale:
            raise ValidationError({"locale": "This field is required."})
        workspace = getattr(request, "workspace", None)
        if workspace and locale not in (workspace.supported_locales or []):
            raise ValidationError({"locale": f"Locale '{locale}' is not enabled for this workspace."})
        if Page.objects.filter(workspace=page.workspace, translation_group=page.translation_group, locale=locale).exists():
            raise ValidationError({"locale": f"A translation for '{locale}' already exists."})
        blocks = list(page.blocks.all())
        new_page = Page(
            workspace=page.workspace,
            title=page.title,
            subtitle=page.subtitle,
            description=page.description,
            short_description=page.short_description,
            parent=page.parent,
            order=page.order,
            status="draft",
            locale=locale,
            translation_group=page.translation_group,
            meta_title=page.meta_title,
            meta_description=page.meta_description,
        )
        new_page.save()
        for block in blocks:
            PageBlock.objects.create(
                page=new_page,
                block_type=block.block_type,
                content=block.content,
                image=block.image,
                order=block.order,
            )
        return Response(self.get_serializer(new_page).data, status=status.HTTP_201_CREATED)

    @action(methods=["get"], detail=True, url_path="translations")
    def translations(self, request, pk=None):
        page = self.get_object()
        siblings = Page.objects.filter(
            workspace=page.workspace, translation_group=page.translation_group,
        ).values("id", "locale", "title", "slug")
        return Response(list(siblings))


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

    def perform_create(self, serializer):
        workspace = getattr(self.request, "workspace", None)
        filters = {"pk": self.kwargs["page_pk"]}
        if workspace is not None:
            filters["workspace"] = workspace
        elif self.request.user and self.request.user.is_staff:
            workspace_id = self.request.query_params.get("workspace")
            if workspace_id:
                filters["workspace_id"] = workspace_id
        page = Page.objects.get(**filters)
        serializer.save(page=page)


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

    @action(methods=["post"], detail=True, url_path="translate")
    def translate(self, request, pk=None):
        service = self.get_object()
        locale = request.data.get("locale")
        if not locale:
            raise ValidationError({"locale": "This field is required."})
        workspace = getattr(request, "workspace", None)
        if workspace and locale not in (workspace.supported_locales or []):
            raise ValidationError({"locale": f"Locale '{locale}' is not enabled for this workspace."})
        if Service.objects.filter(workspace=service.workspace, translation_group=service.translation_group, locale=locale).exists():
            raise ValidationError({"locale": f"A translation for '{locale}' already exists."})
        blocks = list(service.blocks.all())
        new_service = Service(
            workspace=service.workspace,
            category=service.category,
            name=service.name,
            subtitle=service.subtitle,
            description=service.description,
            short_description=service.short_description,
            price=service.price,
            duration_minutes=service.duration_minutes,
            buffer_minutes=service.buffer_minutes,
            capacity=service.capacity,
            status="draft",
            locale=locale,
            translation_group=service.translation_group,
            auto_confirm=service.auto_confirm,
            hero_image=service.hero_image,
            meta_title=service.meta_title,
            meta_description=service.meta_description,
        )
        new_service.save()
        for block in blocks:
            ServiceBlock.objects.create(
                service=new_service,
                block_type=block.block_type,
                content=block.content,
                image=block.image,
                order=block.order,
            )
        return Response(self.get_serializer(new_service).data, status=status.HTTP_201_CREATED)

    @action(methods=["get"], detail=True, url_path="translations")
    def translations(self, request, pk=None):
        service = self.get_object()
        siblings = Service.objects.filter(
            workspace=service.workspace, translation_group=service.translation_group,
        ).values("id", "locale", "name", "slug")
        return Response(list(siblings))


class ServiceBlockViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = ServiceBlockSerializer
    pagination_class = None

    def get_queryset(self):
        qs = ServiceBlock.objects.filter(service_id=self.kwargs["service_pk"])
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
