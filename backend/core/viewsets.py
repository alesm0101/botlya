from rest_framework.exceptions import PermissionDenied


class TenantViewSetMixin:
    """
    Mixin for DRF ViewSets that enforces tenant isolation.

    - get_queryset() filters by request.tenant
    - perform_create() auto-sets tenant on new objects
    - Raises 403 if the user has no tenant
    """

    def get_queryset(self):
        tenant = getattr(self.request, "tenant", None)
        if tenant is None:
            raise PermissionDenied("You must belong to a tenant to access this resource.")
        return super().get_queryset().filter(tenant=tenant)

    def perform_create(self, serializer):
        tenant = getattr(self.request, "tenant", None)
        if tenant is None:
            raise PermissionDenied("You must belong to a tenant to create resources.")
        serializer.save(tenant=tenant)
