from rest_framework import status
from rest_framework.response import Response


def is_hijacked(request) -> bool:
    """True when `request.user` is being impersonated via django-hijack."""
    session = getattr(request, "session", None)
    return bool(session is not None and session.get("hijack_history"))


def hijacked_forbidden_response():
    """403 for identity/ownership changes attempted while impersonating.

    Staff vs superuser rule (docs/ARCHITECTURE.md): hijack is for support —
    seeing what the user sees and fixing content — never for permanent
    identity (password, email, 2FA) or ownership changes on their behalf.
    """
    return Response(
        {
            "detail": "This action is not allowed while impersonating a user.",
            "code": "hijacked_session",
        },
        status=status.HTTP_403_FORBIDDEN,
    )


def can_hijack(*, hijacker, hijacked) -> bool:
    """HIJACK_PERMISSION_CHECK: django-hijack's superusers_and_staff rule,
    plus — when STAFF_REQUIRE_2FA is on — the hijacker must have a confirmed
    TOTP device. Impersonation is the most powerful staff capability; a
    stolen staff password alone must not grant it. (Staff with a confirmed
    device always pass the OTP step at login.)"""
    from django.conf import settings
    from django_otp.plugins.otp_totp.models import TOTPDevice
    from hijack.permissions import superusers_and_staff

    if not superusers_and_staff(hijacker=hijacker, hijacked=hijacked):
        return False
    if settings.STAFF_REQUIRE_2FA:
        return TOTPDevice.objects.filter(user=hijacker, confirmed=True).exists()
    return True
