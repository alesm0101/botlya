from rest_framework.exceptions import PermissionDenied, ValidationError

from tenants.models import Tenant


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
            except Tenant.DoesNotExist:
                raise ValidationError({"tenant": f"Tenant with id '{tenant_id}' not found."})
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
