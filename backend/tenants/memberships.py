from core.audit import log_action

from .models import WorkspaceMembership


def drop_tenant_workspace_access(actor, user, tenant_id):
    """After `user` leaves a tenant, remove their workspace memberships in it
    (audited) and clear `active_workspace` when it pointed there — same rule
    as the team API's "remove from tenant". `/api/auth/me/` assigns a new
    one at the next request."""
    rows = list(
        WorkspaceMembership.objects.filter(user=user, workspace__tenant_id=tenant_id).select_related("workspace")
    )
    for row in rows:
        log_action(
            user=actor, action="delete", instance=row,
            metadata={"source": "admin", "reason": "tenant_membership_removed"},
        )
    WorkspaceMembership.objects.filter(pk__in=[row.pk for row in rows]).delete()
    user.refresh_from_db(fields=["active_workspace"])
    if user.active_workspace_id is not None and user.active_workspace.tenant_id == tenant_id:
        user.active_workspace = None
        user.save(update_fields=["active_workspace"])
