def viewed_tenant(request):
    """The tenant a request works in — one rule for every "caller's tenant".

    Regular users: `request.tenant` (membership-based, set by
    `TenantMiddleware`). Platform staff: the tenant of their active workspace
    — the one they're looking at in the SPA — when that workspace is usable;
    it wins over `request.tenant`, which falls back to their single
    membership and may be another tenant than the one on screen (see
    ARCHITECTURE "Staff tenant context"). Staff with no usable active
    workspace keep `request.tenant` (their membership, or None → god-mode /
    `?tenant=`).
    """
    user = getattr(request, "user", None)
    if user is not None and getattr(user, "is_staff", False):
        workspace = getattr(request, "workspace", None)
        if (
            workspace is not None
            and workspace.active
            and workspace.deleted_at is None
            and workspace.tenant.active
        ):
            return workspace.tenant
    return getattr(request, "tenant", None)
