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

    - get_queryset() filters by request.workspace
    - perform_create() auto-sets workspace on new objects
    - Raises 403 if the user has no workspace
    - Staff users without workspace: see all data or filter by ?workspace=<id>
    """

    def get_queryset(self):
        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and not is_staff:
            raise PermissionDenied("You must belong to a workspace to access this resource.")
        qs = super().get_queryset()
        if workspace is not None:
            return qs.filter(workspace=workspace)
        return qs

    def perform_create(self, serializer):
        workspace, is_staff = _resolve_workspace(self.request)
        if workspace is None and is_staff:
            raise ValidationError({"workspace": "Staff users must provide ?workspace=<id> to create resources."})
        if workspace is None:
            raise PermissionDenied("You must belong to a workspace to create resources.")
        serializer.save(workspace=workspace)
