from django.db.models import Prefetch
from django.utils.text import slugify
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet

from billing.models import APIKey, Plan, Subscription
from blog.models import Post, PostCategory, PostCategoryTranslation, PostTranslation
from bookings.models import Appointment, Availability, AvailabilityOverride
from bookings.slots import get_available_slots
from services.models import (
    Service, ServiceCategory, ServiceCategoryTranslation, ServiceTranslation,
)
from core.audit import diff_changed_fields, log_action
from core.models import AuditLog
from core.permissions import (
    IsTenantAdmin, IsTenantEditor, IsTenantOwner, IsTenantOwnerOrWorkspaceAdmin,
    IsTenantViewer,
)
from core.viewsets import TenantViewSetMixin, WorkspaceViewSetMixin
from django.forms.models import model_to_dict
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from products.models import (
    Category, CategoryTranslation, Product, ProductImage, ProductTranslation,
)
from tenants.models import Workspace

from .translate import (
    perform_category_translate, perform_page_block_translate, perform_page_translate,
    perform_post_translate, perform_product_translate, perform_service_translate,
)
from .serializers import (
    APIKeySerializer,
    AppointmentSerializer,
    AuditLogSerializer,
    AvailabilityOverrideSerializer,
    AvailabilitySerializer,
    CategorySerializer,
    CategoryTranslationSerializer,
    PageBlockSerializer,
    PageBlockTranslationSerializer,
    PageSerializer,
    PageTranslationSerializer,
    PlanSerializer,
    PostCategorySerializer,
    PostCategoryTranslationSerializer,
    PostSerializer,
    PostTranslationSerializer,
    ProductImageSerializer,
    ProductSerializer,
    ProductTranslationSerializer,
    PublicBookingSerializer,
    ServiceCategorySerializer,
    ServiceCategoryTranslationSerializer,
    ServiceSerializer,
    ServiceTranslationSerializer,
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
        if self.action in ("list", "retrieve", "trash"):
            return [IsTenantViewer()]
        if self.action in ("create", "update", "partial_update"):
            return [IsTenantEditor()]
        if self.action in ("destroy", "permanent"):
            return [IsTenantAdmin()]
        return [IsTenantViewer()]


class AuditedTranslationViewSetMixin:
    """Audit hooks for translation viewsets (subclasses of NestedTranslationViewSet).

    NestedTranslationViewSet defines its own perform_create / perform_destroy
    that don't call super, so the mixin overrides them and chains explicitly.
    Add this mixin BEFORE NestedTranslationViewSet in the bases list.
    """

    def perform_create(self, serializer):
        super().perform_create(serializer)
        log_action(user=self.request.user, action="create", instance=serializer.instance)

    def perform_update(self, serializer):
        _audit_update(self, serializer)

    def perform_destroy(self, instance):
        # Log before delete: the helper captures str(instance) eagerly so the
        # audit row stays readable even if the row is hard-deleted afterwards.
        log_action(user=self.request.user, action="delete", instance=instance)
        super().perform_destroy(instance)

    @action(methods=["post"], detail=True, url_path="restore")
    def restore(self, request, *args, **kwargs):
        response = super().restore(request, *args, **kwargs)
        if response.status_code == status.HTTP_200_OK:
            try:
                parent = self._get_parent()
            except self.parent_model.DoesNotExist:
                return response
            locale = kwargs.get(self.lookup_field) or self.kwargs.get(self.lookup_field)
            instance = self.model.objects.filter(
                **{self.parent_fk: parent, "locale": locale},
            ).first()
            if instance is not None:
                log_action(user=request.user, action="restore", instance=instance)
        return response


def _audit_update(viewset, serializer):
    """Run a perform_update with field-level diff logging.

    Snapshots the tracked fields before save, calls serializer.save(), then
    writes one AuditLog row with metadata.changed_fields. The list of tracked
    fields defaults to every concrete model field of the saved instance.
    """
    instance = serializer.instance
    fields = [f.name for f in instance._meta.concrete_fields]
    before = model_to_dict(instance, fields=fields)
    serializer.save()
    changed = diff_changed_fields(before, serializer.instance, fields)
    log_action(
        user=viewset.request.user, action="update", instance=serializer.instance,
        metadata={"changed_fields": changed},
    )


# Workspaces

class WorkspaceViewSet(ModelViewSet):
    serializer_class = WorkspaceSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_permissions(self):
        # Tenant-level mutations (create / delete / restore / permanent /
        # trash workspaces) require tenant owner. Workspace settings update
        # (PATCH: rename, slug, active toggle, locales) require either tenant
        # owner OR workspace admin — owners shouldn't need a per-workspace
        # membership to manage their tenant's workspaces.
        if self.action in ("create", "destroy", "restore", "permanent", "trash", "inactive"):
            return [IsTenantOwner()]
        if self.action in ("update", "partial_update"):
            return [IsTenantOwnerOrWorkspaceAdmin()]
        return [IsAuthenticated()]

    def get_queryset(self):
        user = self.request.user
        if user and user.is_staff and getattr(self.request, "tenant", None) is None:
            return Workspace.objects.all()
        if not (user and user.is_authenticated):
            return Workspace.objects.none()
        # List view: only show active workspaces the user is a member of (so the
        # rail and switcher don't expose ones they can't reach). For
        # detail/PATCH actions, also include workspaces of their tenant when
        # they're a tenant owner — owners can edit any workspace in their
        # tenant without needing a per-workspace membership.
        is_owner = bool(getattr(user, "is_tenant_owner", False))
        tenant = getattr(self.request, "tenant", None)
        if self.action in ("retrieve", "update", "partial_update", "activate") and is_owner and tenant is not None:
            return Workspace.objects.filter(tenant=tenant)
        return (
            Workspace.objects.filter(memberships__user=user, active=True)
            .distinct()
        )

    def perform_create(self, serializer):
        from billing.limits import check_workspace_limit
        from tenants.models import Tenant, WorkspaceMembership

        tenant = getattr(self.request, "tenant", None)
        if tenant is None:
            # Platform staff with no tenant context can create a workspace in
            # any tenant by passing the target tenant id in the body — that's
            # how cross-tenant god-mode reaches the create flow.
            if self.request.user and self.request.user.is_staff:
                target_tenant_id = self.request.data.get("tenant")
                if not target_tenant_id:
                    raise ValidationError({
                        "tenant": "Pick a tenant to create the workspace in.",
                    })
                tenant = Tenant.objects.filter(pk=target_tenant_id).first()
                if tenant is None:
                    raise ValidationError({"tenant": "Tenant not found."})
            else:
                raise PermissionDenied("You must belong to a tenant to create a workspace.")
        check_workspace_limit(tenant)
        workspace = serializer.save(tenant=tenant)
        # Auto-assign the creator as admin of the new workspace so it shows up
        # immediately in their workspace list (get_queryset filters by
        # membership). Skip for cross-tenant staff creates: the staff doesn't
        # belong to the target tenant and shouldn't be added as a member —
        # they can manage the workspace via the platform tab + hijack.
        if not (self.request.user and self.request.user.is_staff and self.request.user.tenant_id is None):
            WorkspaceMembership.objects.get_or_create(
                user=self.request.user, workspace=workspace,
                defaults={"role": "admin"},
            )

    def perform_destroy(self, instance):
        # Refuse to delete the last active+non-deleted workspace of the tenant
        # so the tenant always has somewhere for users to land.
        siblings = Workspace.objects.filter(
            tenant=instance.tenant, active=True,
        ).exclude(pk=instance.pk).count()
        if siblings == 0:
            raise ValidationError({
                "detail": "Cannot delete the last active workspace of a tenant.",
            })
        instance.soft_delete()

    def _scope_workspace_qs(self, request, base_qs):
        """Tenant-scope a Workspace queryset for the request.

        Tenant owners and members see only their own tenant's rows. Platform
        staff without a tenant context see all rows across tenants (god-mode
        for the archive view). An optional `?tenant=<id>` query param lets
        staff narrow the view to a single tenant.
        """
        tenant = getattr(request, "tenant", None)
        if tenant is not None:
            return base_qs.filter(tenant=tenant)
        if request.user and request.user.is_staff:
            tenant_id = request.query_params.get("tenant")
            if tenant_id:
                return base_qs.filter(tenant_id=tenant_id)
            return base_qs
        raise PermissionDenied("You must belong to a tenant.")

    @action(methods=["post"], detail=True)
    def restore(self, request, pk=None):
        qs = Workspace.all_objects.filter(pk=pk, deleted_at__isnull=False)
        workspace = self._scope_workspace_qs(request, qs).first()
        if workspace is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        # Plan limit check on restore: a restored workspace re-enters the count.
        from billing.limits import check_workspace_limit
        check_workspace_limit(workspace.tenant)
        workspace.restore()
        return Response(self.get_serializer(workspace).data)

    @action(methods=["get"], detail=False, url_path="trash")
    def trash(self, request):
        qs = self._scope_workspace_qs(
            request,
            Workspace.all_objects.filter(deleted_at__isnull=False),
        ).order_by("-deleted_at")
        return Response(self.get_serializer(qs, many=True).data)

    @action(methods=["get"], detail=False, url_path="inactive")
    def inactive(self, request):
        """List workspaces that are deactivated (active=False) but NOT
        soft-deleted. Distinct from trash: no expiry, reversible anytime."""
        qs = self._scope_workspace_qs(
            request,
            Workspace.objects.filter(active=False),
        ).order_by("-updated_at")
        return Response(self.get_serializer(qs, many=True).data)

    @action(methods=["delete"], detail=True, url_path="permanent")
    def permanent(self, request, pk=None):
        qs = Workspace.all_objects.filter(pk=pk, deleted_at__isnull=False)
        workspace = self._scope_workspace_qs(request, qs).first()
        if workspace is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        workspace.delete()  # FK CASCADE wipes content, memberships, api keys, etc.
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(methods=["post"], detail=True, url_path="activate")
    def activate(self, request, pk=None):
        workspace = self.get_object()
        # get_queryset already restricts to memberships, but be explicit for staff bypass:
        if not request.user.is_staff:
            from tenants.models import WorkspaceMembership
            if not WorkspaceMembership.objects.filter(
                user=request.user, workspace=workspace
            ).exists():
                raise PermissionDenied("You are not a member of this workspace.")
        request.user.active_workspace = workspace
        request.user.save(update_fields=["active_workspace"])
        # Re-resolve role for the new active workspace so the response reflects it.
        request.workspace = workspace
        request.role = request.user.role_for(workspace)
        from .views_auth import _user_payload
        return Response({
            "workspace": self.get_serializer(workspace).data,
            "user": _user_payload(request.user, request=request),
        })


# -------------------- Nested translation viewset (generic) --------------------

class NestedTranslationViewSet(ModelViewSet):
    """Generic nested translation viewset.

    Subclasses set:
      - parent_model (canonical Model class)
      - parent_url_kwarg (e.g. "product_pk", "page_pk")
      - parent_fk (field name on translation pointing to parent, e.g. "product")
      - model (Translation model class)
      - serializer_class (Translation serializer)
    """
    pagination_class = None
    lookup_field = "locale"
    lookup_value_regex = "[a-z]{2,10}(-[A-Z]{2})?"
    parent_model = None
    parent_url_kwarg = None
    parent_fk = None

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsTenantViewer()]
        if self.action == "destroy":
            return [IsTenantAdmin()]
        return [IsTenantEditor()]

    def _get_parent(self):
        workspace = getattr(self.request, "workspace", None)
        filters = {"pk": self.kwargs[self.parent_url_kwarg]}
        if workspace is not None:
            filters["workspace"] = workspace
        elif self.request.user and self.request.user.is_staff:
            workspace_id = self.request.query_params.get("workspace")
            if workspace_id:
                filters["workspace_id"] = workspace_id
        return self.parent_model.objects.get(**filters)

    def get_queryset(self):
        try:
            parent = self._get_parent()
        except self.parent_model.DoesNotExist:
            return self.model.objects.none()
        return self.model.objects.filter(**{self.parent_fk: parent})

    def perform_create(self, serializer):
        parent = self._get_parent()
        workspace = getattr(parent, "workspace", None) or getattr(self.request, "workspace", None)
        locale = serializer.validated_data.get("locale")
        if locale and self.model.objects.filter(**{self.parent_fk: parent, "locale": locale}).exists():
            raise ValidationError({"locale": f"Translation for locale '{locale}' already exists."})
        # Pre-check (workspace, locale, slug) uniqueness to surface a 400 instead
        # of a DB IntegrityError (500). Slug may be auto-generated from the
        # title/name if the client left it blank — we compute the same preview
        # slugify() the model's save() would use.
        incoming_slug = (serializer.validated_data.get("slug") or "").strip()
        if not incoming_slug:
            title_or_name = (
                serializer.validated_data.get("title")
                or serializer.validated_data.get("name")
                or ""
            )
            incoming_slug = slugify(title_or_name)
        if incoming_slug and workspace and locale:
            if self.model.objects.filter(
                workspace=workspace, locale=locale, slug=incoming_slug,
            ).exists():
                raise ValidationError({
                    "slug": f"A translation with slug '{incoming_slug}' already exists for locale '{locale}'.",
                })
        serializer.save(**{self.parent_fk: parent, "workspace": workspace})

    def perform_destroy(self, instance):
        workspace = getattr(self.request, "workspace", None)
        default_locale = getattr(workspace, "default_locale", None) if workspace else None
        if default_locale and instance.locale == default_locale:
            raise ValidationError({"locale": "Cannot delete the workspace default_locale translation."})
        # Translation models that opted into SoftDeleteMixin go through
        # soft_delete; the rest fall back to a hard delete.
        if hasattr(instance, "soft_delete"):
            instance.soft_delete()
        else:
            instance.delete()

    @action(methods=["post"], detail=True, url_path="restore")
    def restore(self, request, *args, **kwargs):
        """Restore a soft-deleted translation. Available only on models that
        use SoftDeleteMixin (Page/Service translations).
        """
        if not hasattr(self.model, "all_objects"):
            return Response(
                {"detail": "Restore is not supported for this resource."},
                status=status.HTTP_404_NOT_FOUND,
            )
        try:
            parent = self._get_parent()
        except self.parent_model.DoesNotExist:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        locale = kwargs.get(self.lookup_field) or self.kwargs.get(self.lookup_field)
        instance = self.model.all_objects.filter(
            **{self.parent_fk: parent, "locale": locale, "deleted_at__isnull": False},
        ).first()
        if instance is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        if hasattr(instance, "restore"):
            instance.restore()
        else:
            instance.deleted_at = None
            instance.save(update_fields=["deleted_at"])
        return Response(self.get_serializer(instance).data)


# -------------------- Products --------------------

class CategoryViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Category.objects.prefetch_related("translations").all()
    serializer_class = CategorySerializer


class CategoryTranslationViewSet(NestedTranslationViewSet):
    parent_model = Category
    parent_url_kwarg = "category_pk"
    parent_fk = "category"
    model = CategoryTranslation
    serializer_class = CategoryTranslationSerializer


class ProductViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Product.objects.prefetch_related("translations", "images").all()
    serializer_class = ProductSerializer

    @action(methods=["post"], detail=True, url_path="translate", permission_classes=[IsTenantEditor])
    def translate(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        product = Product.objects.filter(workspace=workspace, pk=pk).first()
        if product is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return perform_product_translate(request=request, product=product)


class ProductTranslationViewSet(NestedTranslationViewSet):
    parent_model = Product
    parent_url_kwarg = "product_pk"
    parent_fk = "product"
    model = ProductTranslation
    serializer_class = ProductTranslationSerializer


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


# -------------------- Pages --------------------

class PageViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Page.objects.prefetch_related(
        "translations", "blocks__translations",
    ).all()
    serializer_class = PageSerializer

    def perform_create(self, serializer):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and is_staff:
            raise ValidationError({"workspace": "Staff users must provide ?workspace=<id> to create pages."})
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace to create resources.")
        serializer.save(workspace=workspace)
        log_action(user=self.request.user, action="create", instance=serializer.instance)

    def perform_update(self, serializer):
        _audit_update(self, serializer)

    def perform_destroy(self, instance):
        instance.soft_delete()
        log_action(user=self.request.user, action="delete", instance=instance)

    @action(methods=["post"], detail=True, permission_classes=[IsTenantAdmin])
    def restore(self, request, pk=None):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(request)
        if workspace is None and not is_staff:
            raise PermissionDenied("You must belong to a workspace.")
        qs = Page.all_objects.filter(pk=pk, deleted_at__isnull=False)
        if workspace is not None:
            qs = qs.filter(workspace=workspace)
        page = qs.first()
        if page is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        page.restore()
        log_action(user=request.user, action="restore", instance=page)
        return Response(self.get_serializer(page).data)

    @action(methods=["get"], detail=False, url_path="trash", permission_classes=[IsTenantViewer])
    def trash(self, request):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(request)
        if workspace is None and not is_staff:
            raise PermissionDenied("You must belong to a workspace.")
        # Soft-deleting a Page cascade-soft-deletes its translations and blocks,
        # so the default related managers return empty. Prefetch from
        # *_objects to surface the deleted children for display.
        qs = (
            Page.all_objects.filter(deleted_at__isnull=False)
            .prefetch_related(
                Prefetch("translations", queryset=PageTranslation.all_objects.all()),
                Prefetch(
                    "blocks",
                    queryset=PageBlock.all_objects.prefetch_related(
                        Prefetch(
                            "translations",
                            queryset=PageBlockTranslation.all_objects.all(),
                        ),
                    ),
                ),
            )
            .order_by("-deleted_at")
        )
        # Tenant-bound users see their own workspace; staff sees everything,
        # narrowable via ?workspace=<id> (already resolved by _resolve_workspace).
        if workspace is not None:
            qs = qs.filter(workspace=workspace)
        return Response(self.get_serializer(qs, many=True).data)

    @action(
        methods=["delete"], detail=True, url_path="permanent",
        permission_classes=[IsTenantAdmin],
    )
    def permanent(self, request, pk=None):
        from .lifecycle import page_hard_delete_blockers
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(request)
        if workspace is None and not is_staff:
            raise PermissionDenied("You must belong to a workspace.")
        qs = Page.all_objects.filter(pk=pk, deleted_at__isnull=False)
        if workspace is not None:
            qs = qs.filter(workspace=workspace)
        page = qs.first()
        if page is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        blockers = page_hard_delete_blockers(page)
        if blockers:
            return Response(
                {"error": "has_associations", "details": blockers},
                status=status.HTTP_409_CONFLICT,
            )
        # Capture identity for audit before the row is wiped.
        log_action(user=request.user, action="permanent_delete", instance=page,
                   workspace=page.workspace)
        page.delete()  # real hard-delete; FK CASCADE removes blocks/translations
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(methods=["post"], detail=True, url_path="translate", permission_classes=[IsTenantEditor])
    def translate(self, request, pk=None):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(request)
        if workspace is None and not is_staff:
            raise PermissionDenied("You must belong to a workspace.")
        qs = Page.objects.filter(pk=pk)
        if workspace is not None:
            qs = qs.filter(workspace=workspace)
        page = qs.first()
        if page is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        result = perform_page_translate(request=request, page=page)
        if result.status_code == status.HTTP_201_CREATED:
            log_action(
                user=request.user, action="translate", instance=page,
                metadata={
                    "target_locale": request.data.get("locale"),
                    "source_locale": page.workspace.default_locale,
                    "via": "skip" if request.data.get("skip_translation") else "deepl",
                    "blocks_translated": page.blocks.count(),
                },
            )
        return result


class PageTranslationViewSet(AuditedTranslationViewSetMixin, NestedTranslationViewSet):
    parent_model = Page
    parent_url_kwarg = "page_pk"
    parent_fk = "page"
    model = PageTranslation
    serializer_class = PageTranslationSerializer


class PageBlockViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = PageBlockSerializer
    pagination_class = None

    def get_queryset(self):
        qs = PageBlock.objects.filter(page_id=self.kwargs["page_pk"]).prefetch_related("translations")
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
        log_action(
            user=self.request.user, action="create", instance=serializer.instance,
            workspace=getattr(serializer.instance.page, "workspace", None),
        )

    def perform_update(self, serializer):
        _audit_update(self, serializer)

    def perform_destroy(self, instance):
        log_action(
            user=self.request.user, action="delete", instance=instance,
            workspace=getattr(instance.page, "workspace", None),
        )
        super().perform_destroy(instance)

    @action(methods=["post"], detail=True, url_path="translate", permission_classes=[IsTenantEditor])
    def translate(self, request, page_pk=None, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        block = PageBlock.objects.filter(page__workspace=workspace, page_id=page_pk, pk=pk).first()
        if block is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        result = perform_page_block_translate(request=request, block=block)
        if result.status_code == status.HTTP_201_CREATED:
            log_action(
                user=request.user, action="translate", instance=block,
                workspace=workspace,
                metadata={
                    "target_locale": request.data.get("locale"),
                    "source_locale": workspace.default_locale,
                    "via": "skip" if request.data.get("skip_translation") else "deepl",
                },
            )
        return result


class PageBlockTranslationViewSet(ModelViewSet):
    serializer_class = PageBlockTranslationSerializer
    pagination_class = None
    lookup_field = "locale"
    lookup_value_regex = "[a-z]{2,10}(-[A-Z]{2})?"

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsTenantViewer()]
        if self.action == "destroy":
            return [IsTenantAdmin()]
        return [IsTenantEditor()]

    def _get_block(self):
        workspace = getattr(self.request, "workspace", None)
        filters = {"pk": self.kwargs["block_pk"], "page_id": self.kwargs["page_pk"]}
        if workspace is not None:
            filters["page__workspace"] = workspace
        return PageBlock.objects.get(**filters)

    def get_queryset(self):
        try:
            block = self._get_block()
        except PageBlock.DoesNotExist:
            return PageBlockTranslation.objects.none()
        return PageBlockTranslation.objects.filter(block=block)

    def perform_create(self, serializer):
        block = self._get_block()
        locale = serializer.validated_data.get("locale")
        if locale and PageBlockTranslation.objects.filter(block=block, locale=locale).exists():
            raise ValidationError({"locale": f"Translation for locale '{locale}' already exists."})
        serializer.save(block=block)

    def perform_destroy(self, instance):
        workspace = getattr(self.request, "workspace", None)
        default_locale = getattr(workspace, "default_locale", None) if workspace else None
        if default_locale and instance.locale == default_locale:
            raise ValidationError({"locale": "Cannot delete the workspace default_locale translation."})
        instance.delete()


# -------------------- Blog --------------------

class PostCategoryViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = PostCategory.objects.prefetch_related("translations").all()
    serializer_class = PostCategorySerializer

    def perform_create(self, serializer):
        super().perform_create(serializer)
        log_action(user=self.request.user, action="create", instance=serializer.instance)

    def perform_update(self, serializer):
        _audit_update(self, serializer)

    def perform_destroy(self, instance):
        log_action(user=self.request.user, action="delete", instance=instance)
        super().perform_destroy(instance)


class PostCategoryTranslationViewSet(AuditedTranslationViewSetMixin, NestedTranslationViewSet):
    parent_model = PostCategory
    parent_url_kwarg = "category_pk"
    parent_fk = "category"
    model = PostCategoryTranslation
    serializer_class = PostCategoryTranslationSerializer


class PostViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Post.objects.prefetch_related("translations").all()
    serializer_class = PostSerializer

    def perform_create(self, serializer):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and is_staff:
            raise ValidationError({"workspace": "Staff users must provide ?workspace=<id> to create posts."})
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace to create resources.")
        serializer.save(workspace=workspace, author=self.request.user)
        log_action(user=self.request.user, action="create", instance=serializer.instance)

    def perform_update(self, serializer):
        _audit_update(self, serializer)

    def perform_destroy(self, instance):
        log_action(user=self.request.user, action="delete", instance=instance)
        super().perform_destroy(instance)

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

    @action(methods=["post"], detail=True, url_path="translate", permission_classes=[IsTenantEditor])
    def translate(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        post = Post.objects.filter(workspace=workspace, pk=pk).first()
        if post is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        result = perform_post_translate(request=request, post=post)
        if result.status_code == status.HTTP_201_CREATED:
            log_action(
                user=request.user, action="translate", instance=post,
                metadata={
                    "target_locale": request.data.get("locale"),
                    "source_locale": workspace.default_locale,
                    "via": "skip" if request.data.get("skip_translation") else "deepl",
                },
            )
        return result


class PostTranslationViewSet(AuditedTranslationViewSetMixin, NestedTranslationViewSet):
    parent_model = Post
    parent_url_kwarg = "post_pk"
    parent_fk = "post"
    model = PostTranslation
    serializer_class = PostTranslationSerializer


# -------------------- Billing --------------------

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


# -------------------- Services --------------------

class ServiceCategoryViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = ServiceCategory.objects.prefetch_related("translations").all()
    serializer_class = ServiceCategorySerializer
    pagination_class = None

    @action(methods=["post"], detail=True, url_path="translate", permission_classes=[IsTenantEditor])
    def translate(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        category = ServiceCategory.objects.filter(workspace=workspace, pk=pk).first()
        if category is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        result = perform_category_translate(
            request=request, category=category,
            translation_model=ServiceCategoryTranslation, parent_fk="category",
        )
        if isinstance(result, Response):
            return result
        return Response(
            ServiceCategoryTranslationSerializer(result, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class ServiceCategoryTranslationViewSet(NestedTranslationViewSet):
    parent_model = ServiceCategory
    parent_url_kwarg = "category_pk"
    parent_fk = "category"
    model = ServiceCategoryTranslation
    serializer_class = ServiceCategoryTranslationSerializer


class ServiceViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Service.objects.prefetch_related("translations").all()
    serializer_class = ServiceSerializer

    def perform_create(self, serializer):
        super().perform_create(serializer)
        log_action(user=self.request.user, action="create", instance=serializer.instance)

    def perform_update(self, serializer):
        _audit_update(self, serializer)

    def perform_destroy(self, instance):
        instance.soft_delete()
        log_action(user=self.request.user, action="delete", instance=instance)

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

    @action(methods=["post"], detail=True, permission_classes=[IsTenantAdmin])
    def restore(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        service = Service.all_objects.filter(
            pk=pk, workspace=workspace, deleted_at__isnull=False,
        ).first()
        if service is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        service.restore()
        log_action(user=request.user, action="restore", instance=service)
        return Response(self.get_serializer(service).data)

    @action(methods=["get"], detail=False, url_path="trash", permission_classes=[IsTenantViewer])
    def trash(self, request):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        # Translations were cascade-soft-deleted with the service; prefetch from
        # all_objects so the row's name shows up in the trash UI.
        qs = (
            Service.all_objects.filter(workspace=workspace, deleted_at__isnull=False)
            .prefetch_related(
                Prefetch("translations", queryset=ServiceTranslation.all_objects.all()),
            )
            .order_by("-deleted_at")
        )
        return Response(self.get_serializer(qs, many=True).data)

    @action(
        methods=["delete"], detail=True, url_path="permanent",
        permission_classes=[IsTenantAdmin],
    )
    def permanent(self, request, pk=None):
        from .lifecycle import service_hard_delete_blockers

        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        service = Service.all_objects.filter(
            pk=pk, workspace=workspace, deleted_at__isnull=False,
        ).first()
        if service is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        blockers = service_hard_delete_blockers(service)
        if blockers:
            return Response(
                {"error": "has_associations", "details": blockers},
                status=status.HTTP_409_CONFLICT,
            )
        log_action(user=request.user, action="permanent_delete", instance=service,
                   workspace=service.workspace)
        service.delete()  # real hard-delete; FK CASCADE removes translations + bookings
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(methods=["post"], detail=True, url_path="translate", permission_classes=[IsTenantEditor])
    def translate(self, request, pk=None):
        workspace = getattr(request, "workspace", None)
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace.")
        service = Service.objects.filter(workspace=workspace, pk=pk).first()
        if service is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        result = perform_service_translate(request=request, service=service)
        if result.status_code == status.HTTP_201_CREATED:
            log_action(
                user=request.user, action="translate", instance=service,
                metadata={
                    "target_locale": request.data.get("locale"),
                    "source_locale": workspace.default_locale,
                    "via": "skip" if request.data.get("skip_translation") else "deepl",
                },
            )
        return result


class ServiceTranslationViewSet(AuditedTranslationViewSetMixin, NestedTranslationViewSet):
    parent_model = Service
    parent_url_kwarg = "service_pk"
    parent_fk = "service"
    model = ServiceTranslation
    serializer_class = ServiceTranslationSerializer


# -------------------- Bookings --------------------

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


class AuditLogViewSet(ReadOnlyModelViewSet):
    """Read-only audit log scoped to the active workspace. Admin only."""
    serializer_class = AuditLogSerializer
    permission_classes = [IsTenantAdmin]

    def _expand_related_to(self, qs, value):
        """Resolve ?related_to=Model:id into an OR query that includes all
        descendant audit rows (translations, blocks, block translations).
        Unknown models fall back to an exact (model_name, object_id) match."""
        from django.db.models import Q

        try:
            parent_model, parent_id = value.split(":", 1)
        except ValueError:
            return qs.none()

        if parent_model == "Page":
            translation_ids = list(map(str, PageTranslation.all_objects.filter(
                page_id=parent_id,
            ).values_list("id", flat=True)))
            block_ids = list(map(str, PageBlock.all_objects.filter(
                page_id=parent_id,
            ).values_list("id", flat=True)))
            block_translation_ids = list(map(str, PageBlockTranslation.all_objects.filter(
                block_id__in=block_ids,
            ).values_list("id", flat=True)))
            return qs.filter(
                Q(model_name="Page", object_id=parent_id)
                | Q(model_name="PageTranslation", object_id__in=translation_ids)
                | Q(model_name="PageBlock", object_id__in=block_ids)
                | Q(model_name="PageBlockTranslation", object_id__in=block_translation_ids)
            )
        if parent_model == "Service":
            translation_ids = list(map(str, ServiceTranslation.all_objects.filter(
                service_id=parent_id,
            ).values_list("id", flat=True)))
            return qs.filter(
                Q(model_name="Service", object_id=parent_id)
                | Q(model_name="ServiceTranslation", object_id__in=translation_ids)
            )
        if parent_model == "Post":
            translation_ids = list(map(str, PostTranslation.objects.filter(
                post_id=parent_id,
            ).values_list("id", flat=True)))
            return qs.filter(
                Q(model_name="Post", object_id=parent_id)
                | Q(model_name="PostTranslation", object_id__in=translation_ids)
            )
        return qs.filter(model_name=parent_model, object_id=parent_id)

    def get_queryset(self):
        qs = AuditLog.objects.select_related("user", "workspace").all()
        workspace = getattr(self.request, "workspace", None)
        if workspace is not None:
            qs = qs.filter(workspace=workspace)
        elif self.request.user and self.request.user.is_staff:
            workspace_id = self.request.query_params.get("workspace")
            if workspace_id:
                qs = qs.filter(workspace_id=workspace_id)
        else:
            return AuditLog.objects.none()

        params = self.request.query_params
        if params.get("related_to"):
            qs = self._expand_related_to(qs, params["related_to"])
        elif params.get("object_id"):
            qs = qs.filter(object_id=params["object_id"])
        # model_name and action accept comma-separated values; both apply
        # whether or not related_to was used (narrows the expansion).
        if params.get("model_name"):
            names = [v.strip() for v in params["model_name"].split(",") if v.strip()]
            if names:
                qs = qs.filter(model_name__in=names)
        if params.get("action"):
            actions = [v.strip() for v in params["action"].split(",") if v.strip()]
            if actions:
                qs = qs.filter(action__in=actions)
        if params.get("user"):
            qs = qs.filter(user_id=params["user"])
        if params.get("since"):
            qs = qs.filter(timestamp__gte=params["since"])
        if params.get("until"):
            qs = qs.filter(timestamp__lte=params["until"])
        return qs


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
            raise ValidationError({"starts_at": "This time slot is no longer available."})

        initial_status = "confirmed" if service.auto_confirm else "pending"
        serializer.save(
            workspace=workspace,
            ends_at=ends_at,
            status=initial_status,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)
