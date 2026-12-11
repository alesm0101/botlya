from django.contrib.sessions.models import Session
from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import UserSession
from core.hijack import hijacked_forbidden_response, is_hijacked


def _live_session_keys() -> set[str]:
    """All `django_session.session_key` values that are still valid (not expired)."""
    return set(
        Session.objects.filter(expire_date__gt=timezone.now()).values_list(
            "session_key", flat=True,
        )
    )


def _serialize_session(row: UserSession, current_session_key: str | None) -> dict:
    return {
        "id": str(row.id),
        "user_agent": row.user_agent or "",
        "ip_address": row.ip_address,
        "created_at": row.created_at,
        "last_activity_at": row.last_activity_at,
        "is_current": row.session_key == current_session_key,
    }


@extend_schema(
    tags=["Auth"],
    responses={
        200: inline_serializer("MySessionsResponse", fields={
            "results": serializers.ListField(
                child=inline_serializer("MySessionItem", fields={
                    "id": serializers.UUIDField(),
                    "user_agent": serializers.CharField(),
                    "ip_address": serializers.IPAddressField(allow_null=True),
                    "created_at": serializers.DateTimeField(),
                    "last_activity_at": serializers.DateTimeField(),
                    "is_current": serializers.BooleanField(),
                }),
            ),
        }),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_sessions_view(request):
    """List the user's active sessions. Excludes hijack rows and any rows
    whose underlying `django_session` row is missing/expired."""
    live = _live_session_keys()
    rows = (
        UserSession.objects
        .filter(user=request.user, is_hijack=False, session_key__in=live)
        .order_by("-last_activity_at")
    )
    current_key = request.session.session_key
    return Response({
        "results": [_serialize_session(r, current_key) for r in rows],
    })


@extend_schema(
    tags=["Auth"],
    responses={
        204: OpenApiResponse(description="Session revoked"),
        400: OpenApiResponse(description="Cannot revoke the current session"),
        404: OpenApiResponse(description="Session not found"),
    },
)
@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def revoke_session_view(request, session_id):
    """Revoke a single session by id. Refuses to revoke the caller's
    current session — use logout instead. Deletes both the UserSession
    row and the matching django_session row, so the other device gets
    401 on its next request."""
    if is_hijacked(request):
        return hijacked_forbidden_response()
    current_key = request.session.session_key
    if not current_key:
        # Authenticated requests should always have a session_key; bail
        # defensively so a malformed state can't accidentally let the user
        # revoke their own row (the row.session_key == None comparison
        # would be False against a real session_key, allowing the delete).
        return Response(
            {"detail": "Current session is not initialized."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    row = UserSession.objects.filter(pk=session_id, user=request.user).first()
    if row is None:
        return Response(
            {"detail": "Session not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if row.session_key == current_key:
        return Response(
            {"detail": "Use logout to end the current session."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    with transaction.atomic():
        Session.objects.filter(session_key=row.session_key).delete()
        row.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Auth"],
    request=None,
    responses={
        200: inline_serializer("RevokeOthersResponse", fields={
            "revoked": serializers.IntegerField(),
        }),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def revoke_other_sessions_view(request):
    """Revoke every active session for the user EXCEPT the current one."""
    if is_hijacked(request):
        return hijacked_forbidden_response()
    current_key = request.session.session_key
    if not current_key:
        # Without a current key, .exclude(session_key=None) would not
        # exclude anything → we'd nuke our own session too. Bail.
        return Response(
            {"detail": "Current session is not initialized."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    qs = UserSession.objects.filter(user=request.user).exclude(session_key=current_key)
    keys = list(qs.values_list("session_key", flat=True))
    with transaction.atomic():
        Session.objects.filter(session_key__in=keys).delete()
        deleted, _ = qs.delete()
    return Response({"revoked": deleted})
