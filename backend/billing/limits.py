from rest_framework.exceptions import PermissionDenied

from tenants.models import Workspace


def check_workspace_limit(tenant):
    """
    Check if the tenant has reached the plan limit for workspaces.

    Args:
        tenant: Tenant instance

    Raises:
        PermissionDenied if limit is reached.
    """
    try:
        subscription = tenant.subscription
    except Exception:
        return

    if not subscription.is_active:
        return

    limit = subscription.plan.max_workspaces
    if limit == 0:
        return

    current_count = Workspace.objects.filter(tenant=tenant).count()
    if current_count >= limit:
        raise PermissionDenied({
            "detail": (
                f"Plan limit reached: your '{subscription.plan.name}' plan allows "
                f"a maximum of {limit} workspaces."
            ),
            "code": "workspace_limit",
        })


def check_plan_limit(tenant, resource_model, limit_field):
    """
    Check if the tenant has reached the plan limit for a resource.

    Args:
        tenant: Tenant instance
        resource_model: The Django model class to count (e.g., Product)
        limit_field: The Plan field name for the limit (e.g., "max_products")

    Raises:
        PermissionDenied if limit is reached.
    """
    try:
        subscription = tenant.subscription
    except Exception:
        return

    if not subscription.is_active:
        return

    limit = getattr(subscription.plan, limit_field, 0)
    if limit == 0:
        return

    current_count = resource_model.objects.filter(workspace__tenant=tenant).count()
    if current_count >= limit:
        raise PermissionDenied(
            f"Plan limit reached: your '{subscription.plan.name}' plan allows "
            f"a maximum of {limit} {resource_model._meta.verbose_name_plural}."
        )
