from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import PermissionDenied, ValidationError

from tenants.models import Tenant, Workspace


def _resolve_tenant(request):
    """
    Resolve tenant from request. For staff users without a tenant,
    optionally filter by ?tenant=<id> query param.
    Returns (tenant, is_staff_bypass) tuple.
    """
    tenant = getattr(request, "tenant", None)
    if tenant is not None:
        return tenant, False

    if request.user and request.user.is_staff:
        tenant_id = request.query_params.get("tenant")
        if tenant_id:
            try:
                return Tenant.objects.get(pk=tenant_id), True
            except (Tenant.DoesNotExist, ValueError, DjangoValidationError):
                raise ValidationError({"tenant": f"Tenant with id '{tenant_id}' not found."})
        return None, True

    return None, False


def _resolve_workspace(request):
    """
    Resolve workspace from request. For staff users without a workspace,
    optionally filter by ?workspace=<id> query param.
    Returns (workspace, is_staff_bypass) tuple.
    """
    workspace = getattr(request, "workspace", None)
    if workspace is not None:
        return workspace, False

    if request.user and request.user.is_staff:
        workspace_id = request.query_params.get("workspace")
        if workspace_id:
            try:
                return Workspace.objects.get(pk=workspace_id), True
            except (Workspace.DoesNotExist, ValueError, DjangoValidationError):
                raise ValidationError({"workspace": f"Workspace with id '{workspace_id}' not found."})
        return None, True

    return None, False


class TenantViewSetMixin:
    """
    Mixin for DRF ViewSets that enforces tenant isolation.

    - get_queryset() filters by request.tenant
    - perform_create() auto-sets tenant on new objects
    - Raises 403 if the user has no tenant
    - Staff users without tenant: see all data or filter by ?tenant=<id>
    """

    def get_queryset(self):
        tenant, is_staff = _resolve_tenant(self.request)
        if tenant is None and not is_staff:
            raise PermissionDenied("You must belong to a tenant to access this resource.")
        qs = super().get_queryset()
        if tenant is not None:
            return qs.filter(tenant=tenant)
        return qs

    def perform_create(self, serializer):
        tenant, is_staff = _resolve_tenant(self.request)
        if tenant is None and is_staff:
            raise ValidationError({"tenant": "Staff users must provide ?tenant=<id> to create resources."})
        if tenant is None:
            raise PermissionDenied("You must belong to a tenant to create resources.")
        serializer.save(tenant=tenant)


class WorkspaceViewSetMixin:
    """
    Mixin for DRF ViewSets that enforces workspace isolation.

    - LIST queryset is scoped to request.workspace (the active workspace).
      Non-staff without a workspace get 403; staff sees all rows or narrows
      via ?workspace=<id>.
    - DETAIL / CUSTOM actions return rows from every workspace and rely on
      the permission classes' has_object_permission to gate access against
      the instance's workspace. This unblocks multi-workspace users acting
      on a resource outside their currently selected workspace, which the
      old "filter by request.workspace" behavior turned into a misleading
      404. The auth ladder still enforces denial for users without rights;
      it just lives in has_object_permission now.
    - perform_create() auto-sets workspace on new objects from
      request.workspace (or the staff-supplied ?workspace=<id>).
    """

    def get_queryset(self):
        qs = super().get_queryset()
        # For LIST: keep the active-workspace scope. The SPA shows one
        # workspace at a time, so listings are intentionally narrow.
        if getattr(self, "action", None) == "list":
            workspace, is_staff = _resolve_workspace(self.request)
            if workspace is None and not is_staff:
                raise PermissionDenied(
                    "You must belong to a workspace to access this resource.",
                )
            if workspace is not None:
                return qs.filter(workspace=workspace)
            return qs
        # DETAIL / CUSTOM ACTIONS: return everything; has_object_permission
        # gates access against the instance's workspace.
        return qs

    def perform_create(self, serializer):
        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and is_staff:
            raise ValidationError({"workspace": "Staff users must provide ?workspace=<id> to create resources."})
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace to create resources.")
        serializer.save(workspace=workspace)
