from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import PermissionDenied, ValidationError

from core.tenancy import viewed_tenant
from tenants.models import Tenant, Workspace


def ensure_tenant_writable(tenant):
    """Deactivated tenants are read-only (reactivate the tenant first, in the
    admin): `400 {"code": "tenant_inactive"}`."""
    if not tenant.active:
        raise ValidationError({"detail": "This tenant is deactivated.", "code": "tenant_inactive"})


def _resolve_tenant(request):
    """
    Resolve tenant from request. For staff users without a tenant,
    optionally filter by ?tenant=<id> query param.
    Returns (tenant, is_staff_bypass) tuple.
    """
    is_staff = bool(request.user and request.user.is_staff)
    # Staff naming a tenant explicitly wins over the implicit one (active
    # workspace / membership): explicit beats implicit.
    tenant_id = request.query_params.get("tenant") if is_staff else None
    if tenant_id:
        try:
            tenant = Tenant.objects.get(pk=tenant_id)
        except (Tenant.DoesNotExist, ValueError, DjangoValidationError):
            raise ValidationError({"tenant": f"Tenant with id '{tenant_id}' not found."})
        # Reads (and the archive listing) may look at a deactivated tenant;
        # writes only go to active ones.
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            ensure_tenant_writable(tenant)
        return tenant, True
    tenant = viewed_tenant(request)
    if tenant is not None:
        return tenant, False
    return None, is_staff


def _resolve_workspace(request):
    """
    Resolve the workspace context for a request.

    Returns (workspace, is_staff_bypass).

    Resolution order:
    1. `request.workspace` set by TenantMiddleware (the user's active
       workspace, modulo `?workspace=<id>` overrides handled below) wins
       when present.
    2. `?workspace=<id>` query param: any caller — staff, tenant owner, or
       a regular member with a WorkspaceMembership — can pin a request to
       a specific workspace. Membership is validated for non-staff (staff
       has god-mode and tenant_owner sees every workspace of their tenant);
       a non-allowed workspace_id raises ValidationError so the caller
       can't fish for arbitrary workspaces.
    3. Staff with no `request.workspace` and no `?workspace=` falls
       through to the cross-workspace bypass (returns None, True) — used
       by /api/workspaces/trash/ and similar god-mode listings.
    4. Anything else returns (None, False) and the mixin raises 403.
    """
    user = request.user

    workspace_id = request.query_params.get("workspace")
    if workspace_id:
        try:
            workspace = Workspace.objects.get(pk=workspace_id)
        except (Workspace.DoesNotExist, ValueError, DjangoValidationError):
            raise ValidationError({"workspace": f"Workspace with id '{workspace_id}' not found."})
        if user and user.is_staff:
            return workspace, True
        if user and user.is_authenticated:
            if user.is_owner_of(workspace.tenant_id):
                return workspace, False
            from tenants.models import WorkspaceMembership

            if WorkspaceMembership.objects.filter(user=user, workspace=workspace).exists():
                return workspace, False
        raise ValidationError({"workspace": f"You don't have access to workspace '{workspace_id}'."})

    workspace = getattr(request, "workspace", None)
    if workspace is not None:
        return workspace, False

    if user and user.is_staff:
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
