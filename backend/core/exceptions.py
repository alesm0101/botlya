from rest_framework.exceptions import PermissionDenied
from rest_framework.views import exception_handler as drf_exception_handler


def exception_handler(exc, context):
    """DRF's handler, plus a stable `code` for CSRF failures on
    session-authenticated endpoints (`SessionAuthentication` raises a plain
    PermissionDenied("CSRF Failed: …")), so the SPA can translate them like
    the anonymous endpoints' `csrf_failed`."""
    response = drf_exception_handler(exc, context)
    if (
        response is not None
        and isinstance(exc, PermissionDenied)
        and isinstance(response.data, dict)
        and str(response.data.get("detail", "")).startswith("CSRF Failed")
    ):
        response.data["code"] = "csrf_failed"
    return response
