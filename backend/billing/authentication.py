from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed

from .models import APIKey


class APIKeyAuthentication(BaseAuthentication):
    """
    Authenticates requests using an API key in the Authorization header.
    Format: Authorization: Bearer <api_key>
    """

    keyword = "Bearer"

    def authenticate(self, request):
        auth_header = request.META.get("HTTP_AUTHORIZATION", "")
        if not auth_header.startswith(f"{self.keyword} "):
            return None

        key = auth_header[len(self.keyword) + 1:]
        try:
            api_key = APIKey.objects.select_related("workspace__tenant").get(key=key, active=True)
        except APIKey.DoesNotExist:
            raise AuthenticationFailed("Invalid or inactive API key.")

        api_key.mark_used()
        request.workspace = api_key.workspace
        request.tenant = api_key.workspace.tenant
        return (None, api_key)
