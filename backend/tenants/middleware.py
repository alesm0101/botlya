class TenantMiddleware:
    """
    Injects request.tenant from the authenticated user's tenant.
    Sets request.tenant to None for anonymous users or users without a tenant.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.tenant = None
        request.workspace = None
        if hasattr(request, "user") and request.user.is_authenticated:
            request.tenant = getattr(request.user, "tenant", None)
            request.workspace = getattr(request.user, "workspace", None)
        return self.get_response(request)
