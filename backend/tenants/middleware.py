class TenantMiddleware:
    """
    Injects request.tenant, request.workspace, request.role, and
    request.tenant_membership from the authenticated user.

    Tenant resolution (post `User.tenant` removal) goes through the
    user's `active_workspace.tenant`, with a fallback to the user's
    single `TenantMembership` when no workspace is active yet. The
    membership is cached on the request so per-tenant authority checks
    (e.g. `is_tenant_owner`) don't repeat the lookup.

    `request.role` is the user's role for the *currently active*
    workspace (per WorkspaceMembership).

    All values are None for anonymous users or users without the
    corresponding binding.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.tenant = None
        request.workspace = None
        request.role = None
        request.tenant_membership = None
        if hasattr(request, "user") and request.user.is_authenticated:
            user = request.user
            request.workspace = getattr(user, "active_workspace", None)
            # Single pass that returns both the tenant AND the membership
            # row, so we don't fire two near-identical queries against
            # the same `(user, tenant)` unique index on every authenticated
            # request.
            request.tenant, request.tenant_membership = user.resolved_tenant_context()
            if request.workspace is not None:
                request.role = user.role_for(request.workspace)
        return self.get_response(request)
