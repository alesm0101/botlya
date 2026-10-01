"""Re-authentication checks inside an existing session (email change, 2FA
disable / regenerate, password change).

Wrong passwords and codes here feed the same django-axes budget as the
login form: otherwise a stolen session could guess the password (or a 2FA
code) without limit.
"""
from axes.handlers.proxy import AxesProxyHandler
from django.contrib.auth.signals import user_login_failed
from rest_framework import status
from rest_framework.response import Response


def _django_request(request):
    # axes flags the lockout on the object it receives; AxesMiddleware reads
    # it from Django's request, not DRF's wrapper.
    return getattr(request, "_request", request)


def locked_response(request, user):
    """429 `locked` when the account is locked out, else None."""
    if AxesProxyHandler.is_locked(_django_request(request), credentials={"email": user.email}):
        return Response(
            {"detail": "Too many failed attempts. Try again later.", "code": "locked"},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    return None


def record_failure(request, user, sender=__name__):
    user_login_failed.send(sender=sender, credentials={"email": user.email}, request=_django_request(request))
