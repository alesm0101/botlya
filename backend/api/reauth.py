"""Re-authentication checks inside an existing session (email change, 2FA
disable / regenerate, password change).

Wrong passwords and codes here feed the same django-axes budget as the
login form: otherwise a stolen session could guess the password (or a 2FA
code) without limit.
"""
import time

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


# ---------- One re-authentication rule for every sensitive action ----------
#
# Used by: email change, 2FA setup/confirm from a session, 2FA disable,
# recovery-code regeneration, setting a first password.
#
# - Account with a password: the password, every time.
# - Account without one (Google-only, never set): a login in the last
#   REAUTH_MAX_AGE_SECONDS, every time — a 2FA code never replaces it (the
#   holder of a stolen session could have enrolled that 2FA themselves).
# - `otp="totp"` / `otp="totp_or_recovery"`: also a code from the user's
#   active authenticator (recovery codes only where asked: they can't be
#   minted without a TOTP code, see regenerate).
# Wrong answers count toward the axes lockout.

REAUTH_MAX_AGE_SECONDS = 10 * 60


def recently_authenticated(request) -> bool:
    auth_time = request.session.get("auth_time")
    return isinstance(auth_time, int) and time.time() - auth_time <= REAUTH_MAX_AGE_SECONDS


def _reauth_required():
    return Response(
        {"detail": "For your security, log in again to continue.", "code": "reauth_required"},
        status=status.HTTP_403_FORBIDDEN,
    )


def step_up(request, user, *, password=None, otp_code=None, otp=None):
    """None when the caller proved who they are; otherwise the error
    Response. `otp` is None, "totp" or "totp_or_recovery"."""
    from .views_2fa import (
        RECOVERY_CODE_LENGTH, _consume_recovery_code, _user_has_confirmed_2fa, _verify_totp_atomic,
    )

    has_password = user.has_usable_password()
    needs_otp = otp is not None and _user_has_confirmed_2fa(user)
    password = password if isinstance(password, str) else ""
    otp_code = str(otp_code or "").strip()

    errors = {}
    if has_password and not password:
        errors["current_password"] = "This field is required."
    if needs_otp and not otp_code:
        errors["otp_code"] = "This field is required."
    if errors:
        return Response({**errors, "code": "required"}, status=status.HTTP_400_BAD_REQUEST)

    if (locked := locked_response(request, user)) is not None:
        return locked
    if has_password:
        if not user.check_password(password):
            record_failure(request, user)
            return Response(
                {"current_password": "Current password is incorrect.", "code": "current_password_invalid"},
                status=status.HTTP_400_BAD_REQUEST,
            )
    elif not recently_authenticated(request):
        return _reauth_required()
    if needs_otp:
        if otp == "totp_or_recovery" and len(otp_code) == RECOVERY_CODE_LENGTH:
            ok = _consume_recovery_code(user, otp_code.upper())
        else:
            ok = _verify_totp_atomic(user, otp_code)
        if not ok:
            record_failure(request, user)
            return Response(
                {"otp_code": "Invalid code.", "code": "invalid_otp"},
                status=status.HTTP_400_BAD_REQUEST,
            )
    return None


def require_recent_login_if_passwordless(request, user):
    """Lighter check for enrolling 2FA from a session: an account with a
    password is still protected by it (email change asks for it); one
    without needs a recent login, or a stolen session could enroll its own
    authenticator and present codes from it."""
    if not user.has_usable_password() and not recently_authenticated(request):
        return _reauth_required()
    return None
