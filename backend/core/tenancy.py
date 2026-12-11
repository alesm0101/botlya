def viewed_tenant(request):
    """The tenant a request works in — one rule for every "caller's tenant".

    Regular users: `request.tenant` (membership-based, set by
    `TenantMiddleware`). Platform staff (`is_staff`):
    - with an active workspace: its tenant — the one they're looking at in
      the SPA — if the workspace is still usable, else None (no tenant:
      never silently their membership tenant instead of the one on screen);
    - with no active workspace: `request.tenant` (their membership, or None
      → god-mode / `?tenant=`).
    Staff can still name a tenant explicitly with `?tenant=` where the
    endpoint supports it (`core.viewsets._resolve_tenant`, workspace
    archive); explicit beats implicit. See ARCHITECTURE "Staff tenant context".
    Memoized on the request (one tenant lookup per request).
    """
    if hasattr(request, "_viewed_tenant"):
        return request._viewed_tenant
    tenant = getattr(request, "tenant", None)
    user = getattr(request, "user", None)
    if user is not None and getattr(user, "is_staff", False):
        workspace = getattr(request, "workspace", None)
        if workspace is not None:
            from tenants.models import Tenant

            usable = workspace.active and workspace.deleted_at is None
            tenant = Tenant.objects.filter(pk=workspace.tenant_id, active=True).first() if usable else None
    try:
        request._viewed_tenant = tenant
    except AttributeError:
        pass
    return tenant
