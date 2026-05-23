from django.db.models import Prefetch, Q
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
from pages.models import (
    Page,
    PageBlock,
    PageBlockGalleryImage,
    PageBlockGalleryImageTranslation,
    PageBlockTranslation,
    PageTranslation,
)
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
    PageBlockGalleryImageSerializer,
    PageBlockGalleryImageTranslationSerializer,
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


def _enforce_role_on_object(permission_cls, request, viewset, obj):
    """Re-check a permission class for a single-row mutation when the calling
    @action has its `permission_classes` eclipsed by `TenantPermissionMixin.
    get_permissions` (which routes unknown actions to `IsTenantViewer`).

    Without this, custom actions like `translate`, `reorder`, `clear_image`,
    `restore`, `permanent` silently run under viewer-level permission even
    when their decorator declares a stricter class. Raises PermissionDenied
    on failure.
    """
    perm = permission_cls()
    if not perm.has_permission(request, viewset):
        raise PermissionDenied
    if not perm.has_object_permission(request, viewset, obj):
        raise PermissionDenied


def _enforce_editor_on_object(request, viewset, obj):
    """Shortcut for IsTenantEditor — see _enforce_role_on_object."""
    _enforce_role_on_object(IsTenantEditor, request, viewset, obj)


def _enforce_admin_on_object(request, viewset, obj):
    """Shortcut for IsTenantAdmin — see _enforce_role_on_object."""
    _enforce_role_on_object(IsTenantAdmin, request, viewset, obj)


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
        # Visibility: a user can reach a workspace if they have an explicit
        # WorkspaceMembership in it OR they own its tenant (via
        # TenantMembership.is_owner). Both paths are unioned across ALL of
        # the user's tenants, not just the active one — otherwise switching
        # to a workspace in a different tenant via the desktop tenant
        # switcher 404s (the workspace lives outside the active tenant at
        # request time).
        from tenants.models import TenantMembership

        owned_tenant_ids = list(
            TenantMembership.objects.filter(user=user, is_owner=True)
            .values_list("tenant_id", flat=True)
        )
        reachable = Q(memberships__user=user)
        if owned_tenant_ids:
            reachable |= Q(tenant_id__in=owned_tenant_ids)

        # List view keeps the `active=True` filter so deactivated workspaces
        # don't show up in the rail / switcher.
        if self.action == "list":
            return Workspace.objects.filter(reachable, active=True).distinct()
        # Detail / activate / update / partial_update see all reachable
        # workspaces regardless of `active` so admins can reactivate or
        # patch a deactivated row.
        return Workspace.objects.filter(reachable).distinct()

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
        if not (self.request.user and self.request.user.is_staff and not self.request.user.tenant_memberships.exists()):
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
        # get_queryset already restricts to "reachable" workspaces (explicit
        # membership OR ownership of the workspace's tenant). Keep the
        # explicit double-check for defense in depth — accept either path.
        if not request.user.is_staff:
            from tenants.models import WorkspaceMembership

            has_membership = WorkspaceMembership.objects.filter(
                user=request.user, workspace=workspace,
            ).exists()
            is_owner_of_workspace_tenant = request.user.is_owner_of(workspace.tenant_id)
            if not (has_membership or is_owner_of_workspace_tenant):
                raise PermissionDenied("You are not a member of this workspace.")
        # Enforce the target tenant's 2FA policy at switch time, not just at
        # login. Without this gate, a user belonging to tenants A
        # (require_2fa=True) and B (require_2fa=False) could log in via B
        # without enrolling 2FA, then hop into A by activating one of A's
        # workspaces — operating inside A under A's policies without ever
        # passing the 2FA enrollment that A requires.
        from .views_2fa import _user_has_confirmed_2fa, generate_setup_token

        target_tenant = workspace.tenant
        if (
            getattr(target_tenant, "require_2fa", False)
            and not _user_has_confirmed_2fa(request.user)
        ):
            # The setup_token is only meaningful for *unauthenticated*
            # forced-enrollment paths (login / accept-invite). On this
            # endpoint the caller always has a valid session, so the
            # token would just duplicate what the auth'd
            # `/auth/me/2fa/setup/` endpoint already gives them. We
            # mint it conditionally to avoid leaking a redundant
            # re-login primitive into response bodies and browser
            # caches.
            payload: dict = {"requires_2fa_setup": True}
            if not request.user.is_authenticated:
                payload["setup_token"] = generate_setup_token(request.user)
            return Response(payload, status=status.HTTP_202_ACCEPTED)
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
        product = Product.objects.filter(pk=pk).first()
        if product is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        _enforce_editor_on_object(request, self, product)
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

    def _get_parent_product(self):
        from django.http import Http404

        product = Product.objects.filter(pk=self.kwargs["product_pk"]).first()
        if product is None:
            raise Http404
        # has_object_permission walks .product.workspace and checks the role.
        self.check_object_permissions(self.request, product)
        return product

    def get_queryset(self):
        qs = ProductImage.objects.filter(product_id=self.kwargs["product_pk"])
        if self.action == "list":
            self._get_parent_product()
        return qs

    def perform_create(self, serializer):
        product = self._get_parent_product()
        serializer.save(product=product)


# -------------------- Pages --------------------

class PageViewSet(TenantPermissionMixin, WorkspaceViewSetMixin, ModelViewSet):
    queryset = Page.objects.prefetch_related(
        "translations",
        "blocks__translations",
        "blocks__gallery_images__translations",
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
        page = Page.all_objects.filter(pk=pk, deleted_at__isnull=False).first()
        if page is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        # has_object_permission gates by page.workspace's role, not the
        # request's active workspace — multi-workspace users no longer need
        # to switch context to restore something they own. The explicit
        # IsTenantAdmin re-check defeats the TenantPermissionMixin eclipsing
        # bug that would otherwise let a viewer restore via this action.
        _enforce_admin_on_object(request, self, page)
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
                        Prefetch(
                            "gallery_images",
                            queryset=PageBlockGalleryImage.objects.prefetch_related(
                                "translations",
                            ),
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

        page = Page.all_objects.filter(pk=pk, deleted_at__isnull=False).first()
        if page is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        self.check_object_permissions(request, page)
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
        page = Page.objects.filter(pk=pk).first()
        if page is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        _enforce_editor_on_object(request, self, page)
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

    def _get_page(self):
        from django.http import Http404

        page = Page.objects.filter(pk=self.kwargs["page_pk"]).first()
        if page is None:
            raise Http404
        # Guards both list and create — for detail/update/destroy DRF's
        # check_object_permissions on the PageBlock itself walks .page.workspace.
        self.check_object_permissions(self.request, page)
        return page

    def get_queryset(self):
        # PageBlockSerializer embeds both translations and gallery_images
        # (nested with their own translations); prefetch both to keep the
        # response a constant 3 queries regardless of block count.
        qs = (
            PageBlock.objects
            .filter(page_id=self.kwargs["page_pk"])
            .prefetch_related("translations", "gallery_images__translations")
        )
        if self.action == "list":
            self._get_page()
        return qs

    def get_serializer_context(self):
        context = super().get_serializer_context()
        # Best-effort: surface the parent page for serializer use without
        # tripping the permission check (the page may not be visible to a
        # tenant_owner viewer using the serializer for a public response,
        # but the permission gate already ran for the action that called us).
        page = Page.objects.filter(pk=self.kwargs["page_pk"]).first()
        if page is not None:
            context["page_instance"] = page
        return context

    def perform_create(self, serializer):
        page = self._get_page()
        serializer.save(page=page)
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
        # Soft-delete (consistent with Page). Block cascade-soft-deletes its
        # translations; gallery images stay attached to be visible again on
        # parent restore.
        instance.soft_delete()

    @action(methods=["post"], detail=True, url_path="clear-image",
            permission_classes=[IsTenantEditor])
    def clear_image(self, request, page_pk=None, pk=None):
        block = PageBlock.objects.filter(page_id=page_pk, pk=pk).first()
        if block is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        # TenantPermissionMixin.get_permissions eclipses @action permissions;
        # re-check editor at both permission levels.
        _enforce_editor_on_object(request, self, block)
        if not block.image:
            return Response(self.get_serializer(block).data)
        # Match the gallery image delete convention: clear the DB reference
        # but leave the file in storage. A future janitor cron will purge
        # orphans (see plan §4 + ARCHITECTURE).
        block.image = ""
        block.save(update_fields=["image"])
        log_action(
            user=request.user, action="update", instance=block,
            workspace=getattr(block.page, "workspace", None),
            metadata={"changed_fields": ["image"]},
        )
        return Response(self.get_serializer(block).data)

    @action(methods=["post"], detail=True, url_path="translate", permission_classes=[IsTenantEditor])
    def translate(self, request, page_pk=None, pk=None):
        block = PageBlock.objects.filter(page_id=page_pk, pk=pk).first()
        if block is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        _enforce_editor_on_object(request, self, block)
        block_workspace = block.page.workspace
        result = perform_page_block_translate(request=request, block=block)
        if result.status_code == status.HTTP_201_CREATED:
            log_action(
                user=request.user, action="translate", instance=block,
                workspace=block_workspace,
                metadata={
                    "target_locale": request.data.get("locale"),
                    "source_locale": block_workspace.default_locale,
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


class PageBlockGalleryImageViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = PageBlockGalleryImageSerializer
    pagination_class = None

    def _get_block(self):
        from django.http import Http404

        # PageBlock.objects (default manager) hides soft-deleted blocks, so
        # detail/list flows for gallery images of a trashed block also 404.
        block = PageBlock.objects.filter(
            pk=self.kwargs["block_pk"], page_id=self.kwargs["page_pk"],
        ).first()
        if block is None:
            raise Http404
        if block.block_type != "gallery":
            raise ValidationError(
                {"block": "Gallery images are only allowed on gallery blocks."},
            )
        self.check_object_permissions(self.request, block)
        return block

    def get_queryset(self):
        # Gate every action (incl. retrieve/update/destroy) on the parent
        # block being alive + correct type + caller authorized. `_get_block`
        # raises Http404 / ValidationError / PermissionDenied as appropriate.
        self._get_block()
        return PageBlockGalleryImage.objects.filter(
            block_id=self.kwargs["block_pk"],
            block__deleted_at__isnull=True,
        ).prefetch_related("translations")

    @staticmethod
    def _demote_other_covers(block, keep_id=None):
        qs = PageBlockGalleryImage.objects.select_for_update().filter(
            block=block, is_cover=True,
        )
        if keep_id is not None:
            qs = qs.exclude(pk=keep_id)
        qs.update(is_cover=False)

    def perform_create(self, serializer):
        from django.db import IntegrityError, transaction

        block = self._get_block()
        try:
            with transaction.atomic():
                if serializer.validated_data.get("is_cover"):
                    self._demote_other_covers(block)
                serializer.save(block=block)
        except IntegrityError as exc:
            # Only translate the specific cover-uniqueness violation. Any
            # other IntegrityError (new constraint added later, FK race, etc.)
            # should re-raise so we don't return a misleading message.
            if "unique_cover_per_block" not in str(exc):
                raise
            raise ValidationError(
                {"is_cover": "Another image is already the cover for this block."},
            )
        log_action(
            user=self.request.user, action="create", instance=serializer.instance,
            workspace=getattr(block.page, "workspace", None),
        )

    def perform_update(self, serializer):
        from django.db import IntegrityError, transaction
        from django.forms.models import model_to_dict

        # Field-level diff for audit consistency with the rest of the API
        # (see _audit_update). Snapshot BEFORE the save so changed_fields
        # reflects the user's intent, not the post-save state.
        instance = serializer.instance
        tracked = [f.name for f in instance._meta.concrete_fields]
        before = model_to_dict(instance, fields=tracked)
        try:
            with transaction.atomic():
                if serializer.validated_data.get("is_cover"):
                    self._demote_other_covers(
                        instance.block, keep_id=instance.pk,
                    )
                serializer.save()
        except IntegrityError as exc:
            if "unique_cover_per_block" not in str(exc):
                raise
            raise ValidationError(
                {"is_cover": "Another image is already the cover for this block."},
            )
        changed = diff_changed_fields(before, serializer.instance, tracked)
        log_action(
            user=self.request.user, action="update", instance=serializer.instance,
            workspace=getattr(serializer.instance.block.page, "workspace", None),
            metadata={"changed_fields": changed},
        )

    def perform_destroy(self, instance):
        log_action(
            user=self.request.user, action="delete", instance=instance,
            workspace=getattr(instance.block.page, "workspace", None),
        )
        instance.delete()

    @action(detail=False, methods=["post"], url_path="reorder",
            permission_classes=[IsTenantEditor])
    def reorder(self, request, page_pk=None, block_pk=None):
        import math
        import uuid as _uuid
        from django.db import transaction

        block = self._get_block()
        # TenantPermissionMixin.get_permissions eclipses @action permissions
        # (active set falls through to IsTenantViewer for unknown actions);
        # re-check editor at both permission levels.
        _enforce_editor_on_object(request, self, block)
        # Accept `{"items": [...]}` or a bare top-level list. A bare dict that
        # isn't an items envelope falls through as invalid input.
        if isinstance(request.data, list):
            items = request.data
        elif isinstance(request.data, dict):
            items = request.data.get("items", request.data)
        else:
            items = None
        if not isinstance(items, list):
            raise ValidationError({"items": "Expected a list of {id, order} entries."})
        ids = []
        order_by_id = {}
        # PostgreSQL PositiveIntegerField is INT4 — overflow above this raises
        # DataError and returns 500. Clamp to a safe ceiling here.
        ORDER_MAX = 2_147_483_647
        for entry in items:
            if not isinstance(entry, dict) or "id" not in entry or "order" not in entry:
                raise ValidationError({"items": "Each entry needs an `id` and `order`."})
            try:
                item_id = _uuid.UUID(str(entry["id"]))
            except (ValueError, TypeError):
                raise ValidationError({"items": f"Invalid id: {entry['id']!r}"})
            raw_order = entry["order"]
            # json.loads accepts the bare tokens Infinity / -Infinity / NaN
            # → float. int(inf) raises OverflowError (not ValueError) so we
            # filter to finite numbers before the cast.
            if isinstance(raw_order, float) and not math.isfinite(raw_order):
                raise ValidationError({"items": f"Invalid order: {raw_order!r}"})
            try:
                order_val = int(raw_order)
            except (TypeError, ValueError, OverflowError):
                raise ValidationError({"items": f"Invalid order: {raw_order!r}"})
            if order_val < 0 or order_val > ORDER_MAX:
                raise ValidationError(
                    {"items": f"order must be between 0 and {ORDER_MAX}."},
                )
            ids.append(item_id)
            order_by_id[str(item_id)] = order_val
        owned = set(
            str(pk) for pk in PageBlockGalleryImage.objects.filter(
                block=block, pk__in=ids,
            ).values_list("pk", flat=True)
        )
        unknown = [pk for pk in ids if str(pk) not in owned]
        if unknown:
            raise ValidationError({"items": f"Unknown ids for this block: {unknown}"})
        with transaction.atomic():
            for image in PageBlockGalleryImage.objects.select_for_update().filter(
                block=block, pk__in=ids,
            ):
                image.order = order_by_id[str(image.pk)]
                image.save(update_fields=["order"])
        log_action(
            user=request.user, action="update", instance=block,
            workspace=getattr(block.page, "workspace", None),
            # Use a dedicated metadata key for the bulk-reorder action so
            # queries that filter `metadata->changed_fields` for real column
            # diffs aren't polluted by a synthetic field name.
            metadata={"reorder": {"gallery_images_count": len(ids)}},
        )
        return Response(self.get_serializer(self.get_queryset(), many=True).data)


class PageBlockGalleryImageTranslationViewSet(ModelViewSet):
    serializer_class = PageBlockGalleryImageTranslationSerializer
    pagination_class = None
    lookup_field = "locale"
    lookup_value_regex = "[a-z]{2,10}(-[A-Z]{2})?"

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsTenantViewer()]
        if self.action == "destroy":
            return [IsTenantAdmin()]
        return [IsTenantEditor()]

    def _get_gallery_image(self):
        # block__deleted_at__isnull gates everything against a soft-deleted
        # parent block. Use PageBlock default manager indirectly via the
        # filter; a tombstoned block 404s the whole sub-tree.
        gi = PageBlockGalleryImage.objects.filter(
            pk=self.kwargs["gallery_image_pk"],
            block_id=self.kwargs["block_pk"],
            block__deleted_at__isnull=True,
            block__page_id=self.kwargs["page_pk"],
        ).select_related("block__page").first()
        if gi is None:
            from django.http import Http404
            raise Http404
        self.check_object_permissions(self.request, gi.block)
        return gi

    def get_queryset(self):
        # Run the gate for every action — list / retrieve / update / destroy.
        # _get_gallery_image raises Http404 / PermissionDenied; let it bubble.
        gi = self._get_gallery_image()
        return PageBlockGalleryImageTranslation.objects.filter(gallery_image=gi)

    def perform_create(self, serializer):
        gi = self._get_gallery_image()
        locale = serializer.validated_data.get("locale")
        if locale and PageBlockGalleryImageTranslation.objects.filter(
            gallery_image=gi, locale=locale,
        ).exists():
            raise ValidationError(
                {"locale": f"Translation for locale '{locale}' already exists."},
            )
        serializer.save(gallery_image=gi)
        log_action(
            user=self.request.user, action="create", instance=serializer.instance,
            workspace=getattr(gi.block.page, "workspace", None),
        )

    def perform_update(self, serializer):
        # _audit_update is the standard helper, but it relies on
        # instance.workspace being defined; gallery image translations resolve
        # workspace via .gallery_image.block.page — inline the audit so we
        # can pass the workspace explicitly.
        from django.forms.models import model_to_dict

        instance = serializer.instance
        fields = [f.name for f in instance._meta.concrete_fields]
        before = model_to_dict(instance, fields=fields)
        serializer.save()
        changed = diff_changed_fields(before, serializer.instance, fields)
        log_action(
            user=self.request.user, action="update", instance=serializer.instance,
            workspace=getattr(serializer.instance.gallery_image.block.page, "workspace", None),
            metadata={"changed_fields": changed},
        )

    def perform_destroy(self, instance):
        # Mirror PageBlockTranslationViewSet: don't let callers delete the
        # workspace default_locale translation behind the editor's back.
        workspace = getattr(instance.gallery_image.block.page, "workspace", None)
        default_locale = getattr(workspace, "default_locale", None) if workspace else None
        if default_locale and instance.locale == default_locale:
            raise ValidationError(
                {"locale": "Cannot delete the workspace default_locale translation."},
            )
        log_action(
            user=self.request.user, action="delete", instance=instance,
            workspace=workspace,
        )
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
        post = Post.objects.filter(pk=pk).first()
        if post is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        _enforce_editor_on_object(request, self, post)
        result = perform_post_translate(request=request, post=post)
        if result.status_code == status.HTTP_201_CREATED:
            log_action(
                user=request.user, action="translate", instance=post,
                metadata={
                    "target_locale": request.data.get("locale"),
                    "source_locale": post.workspace.default_locale,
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
        category = ServiceCategory.objects.filter(pk=pk).first()
        if category is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        _enforce_editor_on_object(request, self, category)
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
        service = Service.all_objects.filter(pk=pk, deleted_at__isnull=False).first()
        if service is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        _enforce_admin_on_object(request, self, service)
        service.restore()
        log_action(user=request.user, action="restore", instance=service)
        return Response(self.get_serializer(service).data)

    @action(methods=["get"], detail=False, url_path="trash", permission_classes=[IsTenantViewer])
    def trash(self, request):
        from core.viewsets import _resolve_workspace

        workspace, is_staff = _resolve_workspace(request)
        if workspace is None and not is_staff:
            raise PermissionDenied("You must belong to a workspace.")
        # Translations were cascade-soft-deleted with the service; prefetch from
        # all_objects so the row's name shows up in the trash UI.
        qs = (
            Service.all_objects.filter(deleted_at__isnull=False)
            .prefetch_related(
                Prefetch("translations", queryset=ServiceTranslation.all_objects.all()),
            )
            .order_by("-deleted_at")
        )
        if workspace is not None:
            qs = qs.filter(workspace=workspace)
        return Response(self.get_serializer(qs, many=True).data)

    @action(
        methods=["delete"], detail=True, url_path="permanent",
        permission_classes=[IsTenantAdmin],
    )
    def permanent(self, request, pk=None):
        from .lifecycle import service_hard_delete_blockers

        service = Service.all_objects.filter(pk=pk, deleted_at__isnull=False).first()
        if service is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        self.check_object_permissions(request, service)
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
        service = Service.objects.filter(pk=pk).first()
        if service is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        _enforce_editor_on_object(request, self, service)
        result = perform_service_translate(request=request, service=service)
        if result.status_code == status.HTTP_201_CREATED:
            log_action(
                user=request.user, action="translate", instance=service,
                metadata={
                    "target_locale": request.data.get("locale"),
                    "source_locale": service.workspace.default_locale,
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

    def _get_parent_service(self):
        from django.http import Http404

        service = Service.objects.filter(pk=self.kwargs["service_pk"]).first()
        if service is None:
            raise Http404
        self.check_object_permissions(self.request, service)
        return service

    def get_queryset(self):
        qs = Availability.objects.filter(service_id=self.kwargs["service_pk"])
        if self.action == "list":
            self._get_parent_service()
        return qs

    def perform_create(self, serializer):
        service = self._get_parent_service()
        serializer.save(service=service)


class AvailabilityOverrideViewSet(TenantPermissionMixin, ModelViewSet):
    serializer_class = AvailabilityOverrideSerializer
    pagination_class = None

    def _get_parent_service(self):
        from django.http import Http404

        service = Service.objects.filter(pk=self.kwargs["service_pk"]).first()
        if service is None:
            raise Http404
        self.check_object_permissions(self.request, service)
        return service

    def get_queryset(self):
        qs = AvailabilityOverride.objects.filter(service_id=self.kwargs["service_pk"])
        if self.action == "list":
            self._get_parent_service()
        return qs

    def perform_create(self, serializer):
        service = self._get_parent_service()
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
            gallery_image_ids = list(map(str, PageBlockGalleryImage.objects.filter(
                block_id__in=block_ids,
            ).values_list("id", flat=True)))
            gallery_translation_ids = list(map(str, PageBlockGalleryImageTranslation.objects.filter(
                gallery_image_id__in=gallery_image_ids,
            ).values_list("id", flat=True)))
            return qs.filter(
                Q(model_name="Page", object_id=parent_id)
                | Q(model_name="PageTranslation", object_id__in=translation_ids)
                | Q(model_name="PageBlock", object_id__in=block_ids)
                | Q(model_name="PageBlockTranslation", object_id__in=block_translation_ids)
                | Q(model_name="PageBlockGalleryImage", object_id__in=gallery_image_ids)
                | Q(model_name="PageBlockGalleryImageTranslation", object_id__in=gallery_translation_ids)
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
        from core.viewsets import _resolve_workspace

        qs = AuditLog.objects.select_related("user", "workspace").all()
        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and not is_staff:
            return AuditLog.objects.none()
        if workspace is not None:
            qs = qs.filter(workspace=workspace)
        # Staff with no workspace context sees the audit log of every tenant
        # (god-mode); narrowable via ?workspace=<id> resolved by the helper.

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
