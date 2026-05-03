import logging

from axes.handlers.proxy import AxesProxyHandler
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from accounts.models import User

ME_EDITABLE_FIELDS = ("first_name", "last_name")
ME_MAX_NAME_LENGTH = 150

logger = logging.getLogger(__name__)


def _user_payload(user, request=None):
    """Builds the user dict returned by login/me endpoints.

    `role` is the user's role for the *currently active* workspace
    (per WorkspaceMembership), not a global field. `is_tenant_owner` is
    surfaced separately so the frontend can gate tenant-level UI.
    `request` is used to detect django-hijack sessions so the SPA can
    render the impersonation banner — when present, `request.user` is
    the impersonated target and `request.session["hijack_history"]`
    holds the original (staff) user PKs.
    """
    from django.conf import settings as django_settings
    from tenants.models import Workspace, WorkspaceMembership

    workspace = user.active_workspace
    # If the active workspace was deactivated (by the user via /settings or
    # by an admin), drop it so we re-assign to a still-active one below.
    if workspace is not None and not workspace.active:
        workspace = None
    # Auto-assign first workspace where the user has a membership, if none active yet.
    if workspace is None:
        membership = (
            WorkspaceMembership.objects.filter(user=user, workspace__active=True)
            .select_related("workspace")
            .order_by("workspace__created_at")
            .first()
        )
        if membership is not None:
            workspace = membership.workspace
            user.active_workspace = workspace
            user.save(update_fields=["active_workspace"])
    # Staff fallback: a staff user with a tenant but no membership can still land somewhere.
    if workspace is None and user.is_staff and user.tenant_id is not None:
        workspace = (
            Workspace.objects.filter(tenant_id=user.tenant_id, active=True)
            .order_by("created_at")
            .first()
        )
        if workspace is not None:
            user.active_workspace = workspace
            user.save(update_fields=["active_workspace"])

    tenant = user.tenant
    role = user.role_for(workspace) if workspace else None

    # django-hijack: detect impersonation so the SPA can render the banner
    # with the hijacker identity and a "Stop impersonating" action.
    hijacker_id = None
    hijacker_email = None
    if request is not None and getattr(request, "session", None) is not None:
        history = request.session.get("hijack_history", []) or []
        if history:
            hijacker_id = history[-1]
            hijacker = User.objects.filter(pk=hijacker_id).only("email").first()
            if hijacker is not None:
                hijacker_email = hijacker.email

    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "role": role,
        "is_tenant_owner": user.is_tenant_owner,
        "is_staff": user.is_staff,
        "tenant_id": user.tenant_id,
        "tenant_name": tenant.name if tenant else None,
        "tenant_slug": tenant.slug if tenant else None,
        "active_workspace_id": workspace.id if workspace else None,
        "active_workspace_name": workspace.name if workspace else None,
        "active_workspace_slug": workspace.slug if workspace else None,
        "ui_locale": user.ui_locale or None,
        "has_password": user.has_usable_password(),
        "purge_retention_days": django_settings.PURGE_RETENTION_DAYS,
        "is_hijacked": hijacker_id is not None,
        "hijacker_id": str(hijacker_id) if hijacker_id is not None else None,
        "hijacker_email": hijacker_email,
    }


def axes_lockout_response(request, credentials, *args, **kwargs):
    """Custom lockout response for django-axes."""
    return JsonResponse(
        {"detail": "Too many failed login attempts. Please try again in 30 minutes."},
        status=429,
    )


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("LoginRequest", fields={
        "email": serializers.EmailField(),
        "password": serializers.CharField(),
        "remember": serializers.BooleanField(required=False, default=False),
    }),
    responses={
        200: inline_serializer("LoginResponse", fields={
            "id": serializers.IntegerField(),
            "username": serializers.CharField(),
            "email": serializers.EmailField(),
            "first_name": serializers.CharField(),
            "last_name": serializers.CharField(),
            "role": serializers.CharField(allow_null=True),
            "is_tenant_owner": serializers.BooleanField(),
            "is_staff": serializers.BooleanField(),
            "is_hijacked": serializers.BooleanField(),
            "hijacker_id": serializers.CharField(allow_null=True),
            "hijacker_email": serializers.CharField(allow_null=True),
            "tenant_id": serializers.IntegerField(allow_null=True),
            "tenant_name": serializers.CharField(allow_null=True),
            "tenant_slug": serializers.CharField(allow_null=True),
            "active_workspace_id": serializers.IntegerField(allow_null=True),
            "active_workspace_name": serializers.CharField(allow_null=True),
            "active_workspace_slug": serializers.CharField(allow_null=True),
            "ui_locale": serializers.CharField(allow_null=True),
            "has_password": serializers.BooleanField(),
            "purge_retention_days": serializers.IntegerField(),
        }),
        400: OpenApiResponse(description="Missing fields"),
        401: OpenApiResponse(description="Invalid credentials"),
        429: OpenApiResponse(description="Too many failed attempts"),
    },
)
@api_view(["POST"])
@permission_classes([AllowAny])
def login_view(request):
    # Email is the USERNAME_FIELD on User, but Django's `authenticate` always
    # accepts `username=...` — passing the lowercased email here matches the
    # storage normalization in `User.save()` and avoids a case-sensitivity
    # mismatch on lookup.
    email = request.data.get("email", "").strip().lower()
    password = request.data.get("password", "")

    if not email or not password:
        return Response(
            {"detail": "Email and password are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if AxesProxyHandler.is_locked(request, credentials={"username": email}):
        return Response(
            {"detail": "Too many failed login attempts. Please try again in 30 minutes."},
            status=429,
        )

    user = authenticate(request, username=email, password=password)
    if user is None:
        return Response(
            {"detail": "Invalid email or password."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    login(request, user)
    remember = request.data.get("remember", False)
    if not remember:
        request.session.set_expiry(0)
    else:
        request.session.set_expiry(60 * 60 * 24 * 30)
    return Response(_user_payload(user, request=request))


@extend_schema(
    tags=["Auth"],
    request=None,
    responses={200: inline_serializer("LogoutResponse", fields={
        "detail": serializers.CharField(),
    })},
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_view(request):
    logout(request)
    return Response({"detail": "Logged out."})


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("MePatchRequest", fields={
        "first_name": serializers.CharField(required=False, max_length=ME_MAX_NAME_LENGTH, allow_blank=True),
        "last_name": serializers.CharField(required=False, max_length=ME_MAX_NAME_LENGTH, allow_blank=True),
    }),
    responses={
        200: inline_serializer("MeResponse", fields={
            "id": serializers.IntegerField(),
            "username": serializers.CharField(),
            "email": serializers.EmailField(),
            "first_name": serializers.CharField(),
            "last_name": serializers.CharField(),
            "role": serializers.CharField(allow_null=True),
            "is_tenant_owner": serializers.BooleanField(),
            "is_staff": serializers.BooleanField(),
            "is_hijacked": serializers.BooleanField(),
            "hijacker_id": serializers.CharField(allow_null=True),
            "hijacker_email": serializers.CharField(allow_null=True),
            "tenant_id": serializers.IntegerField(allow_null=True),
            "tenant_name": serializers.CharField(allow_null=True),
            "tenant_slug": serializers.CharField(allow_null=True),
            "active_workspace_id": serializers.IntegerField(allow_null=True),
            "active_workspace_name": serializers.CharField(allow_null=True),
            "active_workspace_slug": serializers.CharField(allow_null=True),
            "ui_locale": serializers.CharField(allow_null=True),
            "has_password": serializers.BooleanField(),
            "purge_retention_days": serializers.IntegerField(),
        }),
        400: OpenApiResponse(description="Validation error"),
        403: OpenApiResponse(description="Not authenticated"),
    },
)
@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def me_view(request):
    if request.method == "PATCH":
        errors = {}
        updates = {}
        for field in ME_EDITABLE_FIELDS:
            if field not in request.data:
                continue
            value = request.data.get(field)
            if value is None:
                value = ""
            if not isinstance(value, str):
                errors[field] = "This field must be a string."
                continue
            value = value.strip()
            if len(value) > ME_MAX_NAME_LENGTH:
                errors[field] = f"Max length is {ME_MAX_NAME_LENGTH} characters."
                continue
            updates[field] = value
        if errors:
            return Response(errors, status=status.HTTP_400_BAD_REQUEST)
        if updates:
            for field, value in updates.items():
                setattr(request.user, field, value)
            request.user.save(update_fields=list(updates.keys()))
    return Response(_user_payload(request.user, request=request))


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("UpdateLocaleRequest", fields={
        "ui_locale": serializers.CharField(),
    }),
    responses={200: inline_serializer("UpdateLocaleResponse", fields={
        "ui_locale": serializers.CharField(),
    })},
)
@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def update_locale_view(request):
    ui_locale = request.data.get("ui_locale", "")
    request.user.ui_locale = ui_locale
    request.user.save(update_fields=["ui_locale"])
    return Response({"ui_locale": ui_locale})


@extend_schema(
    tags=["Auth"],
    responses={200: inline_serializer("CsrfResponse", fields={
        "csrfToken": serializers.CharField(),
    })},
)
@api_view(["GET"])
@permission_classes([AllowAny])
def csrf_view(request):
    return Response({"csrfToken": get_token(request)})


class ForgotPasswordThrottle(AnonRateThrottle):
    """Limits forgot-password requests to 3 per 5 minutes per IP."""
    rate = "3/min"

    def parse_rate(self, rate):
        num_requests, _ = super().parse_rate(rate)
        return (num_requests, 300)

    def get_cache_key(self, request, view):
        return f"forgot_password_{self.get_ident(request)}"


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("ForgotPasswordRequest", fields={
        "email": serializers.EmailField(),
    }),
    responses={
        200: inline_serializer("ForgotPasswordResponse", fields={
            "detail": serializers.CharField(),
        }),
        400: OpenApiResponse(description="Email is required"),
        429: OpenApiResponse(description="Too many attempts"),
    },
)
@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ForgotPasswordThrottle])
def forgot_password_view(request):
    email = request.data.get("email", "").strip().lower()
    if not email:
        return Response(
            {"detail": "Email is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        user = User.objects.get(email=email)
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        reset_url = f"http://localhost:5173/reset-password?uid={uid}&token={token}"
        send_mail(
            subject="Reset your Botlya password",
            message=f"Click the link to reset your password:\n\n{reset_url}",
            from_email=None,
            recipient_list=[email],
        )
        logger.info(f"Password reset URL: {reset_url}")
    except User.DoesNotExist:
        pass

    return Response({"detail": "If an account with that email exists, a reset link has been sent."})


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("ChangePasswordRequest", fields={
        "current_password": serializers.CharField(),
        "new_password": serializers.CharField(),
        "confirm_password": serializers.CharField(),
    }),
    responses={
        200: inline_serializer("ChangePasswordResponse", fields={
            "detail": serializers.CharField(),
        }),
        400: OpenApiResponse(description="Validation error"),
        403: OpenApiResponse(description="Not authenticated"),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password_view(request):
    has_password = request.user.has_usable_password()
    current = request.data.get("current_password", "")
    new = request.data.get("new_password", "")
    confirm = request.data.get("confirm_password", "")

    errors = {}
    if has_password and not current:
        errors["current_password"] = "This field is required."
    if not new:
        errors["new_password"] = "This field is required."
    if not confirm:
        errors["confirm_password"] = "This field is required."
    if errors:
        return Response(errors, status=status.HTTP_400_BAD_REQUEST)

    if new != confirm:
        return Response(
            {"confirm_password": "Passwords do not match."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if has_password:
        if not request.user.check_password(current):
            return Response(
                {"current_password": "Current password is incorrect."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if new == current:
            return Response(
                {"new_password": "New password must differ from current password."},
                status=status.HTTP_400_BAD_REQUEST,
            )

    try:
        validate_password(new, request.user)
    except DjangoValidationError as e:
        return Response(
            {"new_password": list(e.messages)},
            status=status.HTTP_400_BAD_REQUEST,
        )

    request.user.set_password(new)
    request.user.save()
    update_session_auth_hash(request, request.user)
    return Response({"detail": "Password set." if not has_password else "Password changed."})


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("ResetPasswordRequest", fields={
        "uid": serializers.CharField(),
        "token": serializers.CharField(),
        "new_password": serializers.CharField(),
    }),
    responses={
        200: inline_serializer("ResetPasswordResponse", fields={
            "detail": serializers.CharField(),
        }),
        400: OpenApiResponse(description="Invalid token or password validation failed"),
    },
)
@api_view(["POST"])
@permission_classes([AllowAny])
def reset_password_view(request):
    uid = request.data.get("uid", "")
    token = request.data.get("token", "")
    new_password = request.data.get("new_password", "")

    if not uid or not token or not new_password:
        return Response(
            {"detail": "uid, token, and new_password are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        user_id = force_str(urlsafe_base64_decode(uid))
        user = User.objects.get(pk=user_id)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist):
        return Response(
            {"detail": "Invalid or expired reset link."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if not default_token_generator.check_token(user, token):
        return Response(
            {"detail": "Invalid or expired reset link."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        validate_password(new_password, user)
    except DjangoValidationError as e:
        return Response(
            {"detail": e.messages},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user.set_password(new_password)
    user.save()
    return Response({"detail": "Password has been reset successfully."})
