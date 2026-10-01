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
