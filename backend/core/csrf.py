from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.permissions import BasePermission


class _CsrfCheck(CsrfViewMiddleware):
    def _reject(self, request, reason):
        return reason


class CsrfFailed(APIException):
    status_code = status.HTTP_403_FORBIDDEN
    default_code = "csrf_failed"


class CsrfEnforced(BasePermission):
    """AllowAny + CSRF for the anonymous auth endpoints (login, OTP, invite
    accept, password reset, 2FA setup/activation…).

    DRF only enforces CSRF for session-authenticated requests, so without
    this a cross-site form could POST credentials and sign the victim's
    browser into an attacker's account (login CSRF). The SPA already sends
    `X-CSRFToken` on every non-GET request.
    """

    def has_permission(self, request, view):
        if request.method in ("GET", "HEAD", "OPTIONS", "TRACE"):
            return True
        check = _CsrfCheck(lambda req: None)
        check.process_request(request)
        reason = check.process_view(request, None, (), {})
        if reason:
            raise CsrfFailed({"detail": f"CSRF Failed: {reason}", "code": "csrf_failed"})
        return True
