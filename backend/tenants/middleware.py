class TenantMiddleware:
    """
    Injects request.tenant, request.workspace, and request.role from the
    authenticated user. `request.role` is the user's role for the *currently
    active* workspace (per WorkspaceMembership), cached on the request to
    avoid repeated DB hits across permission checks.

    All three values are None for anonymous users or users without a tenant
    / workspace / membership.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.tenant = None
        request.workspace = None
        request.role = None
        if hasattr(request, "user") and request.user.is_authenticated:
            request.tenant = getattr(request.user, "tenant", None)
            request.workspace = getattr(request.user, "active_workspace", None)
            if request.workspace is not None:
                request.role = request.user.role_for(request.workspace)
        return self.get_response(request)
