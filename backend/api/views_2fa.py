"""TOTP two-factor authentication endpoints.

Built on top of `django-otp` (TOTPDevice for the authenticator + StaticDevice
for hashed single-use recovery codes). The login flow is split in two
steps to avoid creating a session before OTP is verified.

Three enforcement levels:
- Individual opt-in (any user enables from /profile).
- Tenant enforcement: tenant owner toggles `Tenant.require_2fa` from
  /settings (or Django staff via /admin). Forces all members of the
  tenant to enroll at next login.
- Platform: same toggle as tenant — staff just flips it for any tenant.

The forced-setup flow uses a short-lived signed `setup_token` so users
who can't authenticate without 2FA (because the gate redirected them
mid-login) can still call /setup/ and /confirm/ to enroll.
"""

import secrets
from typing import Optional

from axes.signals import user_login_failed as axes_user_login_failed
from django.contrib.auth import get_user_model, login
from django.contrib.auth.signals import user_login_failed
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.db import transaction
from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
from django_otp.plugins.otp_totp.models import TOTPDevice
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

User = get_user_model()

OTP_TOKEN_TTL_SECONDS = 15 * 60
OTP_TOKEN_SALT = "2fa.otp"
SETUP_TOKEN_SALT = "2fa.setup"
RECOVERY_CODE_COUNT = 10
RECOVERY_CODE_LENGTH = 10
RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
TOTP_CODE_LENGTH = 6


# ---------- Token helpers ----------

def _make_token(user, salt: str) -> str:
    return TimestampSigner(salt=salt).sign_object({"uid": str(user.pk)})


def _verify_token(token: str, salt: str) -> Optional["User"]:
    try:
        payload = TimestampSigner(salt=salt).unsign_object(token, max_age=OTP_TOKEN_TTL_SECONDS)
    except (BadSignature, SignatureExpired):
        return None
    return User.objects.filter(pk=payload.get("uid")).first()


def generate_otp_token(user) -> str:
    """Used after a successful password login when the user has 2FA enabled."""
    return _make_token(user, OTP_TOKEN_SALT)


def generate_setup_token(user) -> str:
    """Used when tenant.require_2fa forces an enrollment before the session
    is created; passed to /2fa/setup/ and /2fa/confirm/ in the Authorization
    header."""
    return _make_token(user, SETUP_TOKEN_SALT)


def _user_has_confirmed_2fa(user) -> bool:
    return TOTPDevice.objects.filter(user=user, confirmed=True).exists()


def _user_must_setup_2fa(user) -> bool:
    """The tenant requires 2FA but this user hasn't enrolled yet."""
    if _user_has_confirmed_2fa(user):
        return False
    tenant = getattr(user, "tenant", None)
    return bool(tenant and getattr(tenant, "require_2fa", False))


# ---------- Recovery codes ----------

def _generate_recovery_codes() -> list[str]:
    return [
        "".join(secrets.choice(RECOVERY_CODE_ALPHABET) for _ in range(RECOVERY_CODE_LENGTH))
        for _ in range(RECOVERY_CODE_COUNT)
    ]


def _replace_recovery_codes(user) -> list[str]:
    """Wipe existing static tokens and create a fresh batch. Returns the
    plaintext codes — the only time the user ever sees them."""
    device, _ = StaticDevice.objects.get_or_create(user=user, name="recovery")
    device.token_set.all().delete()
    codes = _generate_recovery_codes()
    StaticToken.objects.bulk_create([
        StaticToken(device=device, token=code) for code in codes
    ])
    return codes


def _consume_recovery_code(user, code: str) -> bool:
    """Returns True if `code` matched a single-use static token; consumes it."""
    device = StaticDevice.objects.filter(user=user, confirmed=True).first()
    if device is None:
        return False
    token = device.token_set.filter(token=code).first()
    if token is None:
        return False
    token.delete()
    return True


# ---------- Resolve the acting user (session OR setup_token) ----------

def _resolve_setup_user(request):
    """For setup/confirm called during forced enrollment: accept the
    setup_token via the `X-Setup-Token` header. We can't use
    `Authorization: Bearer …` because the global APIKeyAuthentication
    claims that header for billing API keys. Falls back to the
    authenticated session for the normal opt-in flow."""
    if request.user.is_authenticated:
        return request.user
    token = request.META.get("HTTP_X_SETUP_TOKEN", "")
    if token:
        return _verify_token(token, SETUP_TOKEN_SALT)
    return None


# ---------- Endpoints: setup / confirm / status / disable / regenerate ----------

@extend_schema(
    tags=["Auth"],
    request=None,
    responses={
        200: inline_serializer("Setup2FAResponse", fields={
            "otpauth_uri": serializers.CharField(),
        }),
        400: OpenApiResponse(description="2FA already enabled"),
        401: OpenApiResponse(description="Not authenticated and no setup token"),
    },
)
@api_view(["POST"])
@permission_classes([AllowAny])
def setup_view(request):
    user = _resolve_setup_user(request)
    if user is None:
        return Response(
            {"detail": "Authentication required."},
            status=status.HTTP_401_UNAUTHORIZED,
        )
    if _user_has_confirmed_2fa(user):
        return Response(
            {"detail": "Two-factor authentication is already enabled."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # Wipe any unconfirmed devices from previous incomplete attempts.
    TOTPDevice.objects.filter(user=user, confirmed=False).delete()
    device = TOTPDevice.objects.create(user=user, name="default", confirmed=False)
    return Response({"otpauth_uri": device.config_url})


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("Confirm2FARequest", fields={
        "code": serializers.CharField(min_length=TOTP_CODE_LENGTH, max_length=TOTP_CODE_LENGTH),
    }),
    responses={
        200: inline_serializer("Confirm2FAResponse", fields={
            "recovery_codes": serializers.ListField(child=serializers.CharField()),
        }),
        400: OpenApiResponse(description="Invalid code or no pending device"),
        401: OpenApiResponse(description="Not authenticated and no setup token"),
    },
)
@api_view(["POST"])
@permission_classes([AllowAny])
def confirm_view(request):
    user = _resolve_setup_user(request)
    if user is None:
        return Response(
            {"detail": "Authentication required."},
            status=status.HTTP_401_UNAUTHORIZED,
        )
    code = (request.data.get("code") or "").strip()
    device = TOTPDevice.objects.filter(user=user, confirmed=False).order_by("-id").first()
    if device is None:
        return Response(
            {"detail": "No pending TOTP device. Call /2fa/setup/ first."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not device.verify_token(code):
        return Response(
            {"code": "Invalid code. Try again."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    with transaction.atomic():
        device.confirmed = True
        device.save(update_fields=["confirmed"])
        # Some confirmed-device flows of django-otp also require the
        # StaticDevice itself to be confirmed for `consume_token` to work.
        StaticDevice.objects.filter(user=user).update(confirmed=True)
        codes = _replace_recovery_codes(user)
        StaticDevice.objects.filter(user=user).update(confirmed=True)
    return Response({"recovery_codes": codes})


@extend_schema(
    tags=["Auth"],
    responses={
        200: inline_serializer("Status2FAResponse", fields={
            "enabled": serializers.BooleanField(),
            "recovery_codes_remaining": serializers.IntegerField(),
            "tenant_required": serializers.BooleanField(),
        }),
    },
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def status_view(request):
    enabled = _user_has_confirmed_2fa(request.user)
    remaining = 0
    device = StaticDevice.objects.filter(user=request.user).first()
    if device is not None:
        remaining = device.token_set.count()
    tenant = getattr(request.user, "tenant", None)
    return Response({
        "enabled": enabled,
        "recovery_codes_remaining": remaining,
        "tenant_required": bool(tenant and getattr(tenant, "require_2fa", False)),
    })


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("Disable2FARequest", fields={
        "current_password": serializers.CharField(required=False, allow_blank=True),
        "code": serializers.CharField(min_length=TOTP_CODE_LENGTH),
    }),
    responses={
        204: OpenApiResponse(description="2FA disabled"),
        400: OpenApiResponse(description="Wrong password / code, or tenant requires 2FA"),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def disable_view(request):
    user = request.user
    # Tenant enforcement blocks self-disable. Staff has to either lift the
    # tenant flag or remove the user's TOTPDevice via /admin.
    if user.tenant and getattr(user.tenant, "require_2fa", False):
        return Response(
            {"detail": "Your tenant requires 2FA. Contact a tenant owner to disable enforcement."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not _user_has_confirmed_2fa(user):
        return Response(
            {"detail": "Two-factor authentication is not enabled."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    current_password = request.data.get("current_password", "")
    code = (request.data.get("code") or "").strip()
    if user.has_usable_password() and not user.check_password(current_password):
        return Response(
            {"current_password": "Current password is incorrect."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    device = TOTPDevice.objects.filter(user=user, confirmed=True).first()
    if device is None or not device.verify_token(code):
        return Response(
            {"code": "Invalid code."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    with transaction.atomic():
        TOTPDevice.objects.filter(user=user).delete()
        StaticDevice.objects.filter(user=user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("Regenerate2FARequest", fields={
        "current_password": serializers.CharField(required=False, allow_blank=True),
    }),
    responses={
        200: inline_serializer("Regenerate2FAResponse", fields={
            "recovery_codes": serializers.ListField(child=serializers.CharField()),
        }),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def regenerate_codes_view(request):
    user = request.user
    if not _user_has_confirmed_2fa(user):
        return Response(
            {"detail": "Enable 2FA first."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    current_password = request.data.get("current_password", "")
    if user.has_usable_password() and not user.check_password(current_password):
        return Response(
            {"current_password": "Current password is incorrect."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    codes = _replace_recovery_codes(user)
    return Response({"recovery_codes": codes})


# ---------- Login: second step (OTP) ----------

@extend_schema(
    tags=["Auth"],
    request=inline_serializer("LoginOtpRequest", fields={
        "otp_token": serializers.CharField(),
        "code": serializers.CharField(),
    }),
    responses={
        200: OpenApiResponse(description="Login completed; user payload returned (same shape as /login/)."),
        400: OpenApiResponse(description="Invalid or expired token"),
        401: OpenApiResponse(description="Wrong code"),
        429: OpenApiResponse(description="Too many failed attempts"),
    },
)
@api_view(["POST"])
@permission_classes([AllowAny])
def login_otp_view(request):
    from .views_auth import _user_payload  # local import to avoid circular

    token = request.data.get("otp_token", "")
    code = (request.data.get("code") or "").strip()
    user = _verify_token(token, OTP_TOKEN_SALT)
    if user is None:
        return Response(
            {"detail": "Invalid or expired login token. Please log in again."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Differentiate by length: TOTP is 6 digits, recovery codes are 10 chars.
    accepted = False
    if len(code) == TOTP_CODE_LENGTH and code.isdigit():
        device = TOTPDevice.objects.filter(user=user, confirmed=True).first()
        if device and device.verify_token(code):
            accepted = True
    elif len(code) == RECOVERY_CODE_LENGTH:
        accepted = _consume_recovery_code(user, code)

    if not accepted:
        # Reuse the axes lockout budget by emitting the same signal as a
        # failed password — credentials keyed on email so it stacks with
        # password failures (5 fails in 30 min → lock).
        user_login_failed.send(
            sender=__name__,
            credentials={"email": user.email},
            request=request,
        )
        return Response(
            {"code": "Invalid code. Please try again."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    # Pin the auth backend Django expects when login() is called outside
    # `authenticate()` — same backend the password path uses.
    user.backend = "allauth.account.auth_backends.AuthenticationBackend"
    login(request, user)
    return Response(_user_payload(user, request=request))


# ---------- Tenant-level enforcement toggle ----------

@extend_schema(
    tags=["Auth"],
    request=inline_serializer("UpdateTenantRequire2FARequest", fields={
        "require_2fa": serializers.BooleanField(),
    }),
    responses={
        200: inline_serializer("UpdateTenantRequire2FAResponse", fields={
            "require_2fa": serializers.BooleanField(),
        }),
        403: OpenApiResponse(description="Not a tenant owner"),
        404: OpenApiResponse(description="No tenant"),
    },
)
@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def update_tenant_require_2fa_view(request):
    """Flip Tenant.require_2fa. Gated by is_tenant_owner — workspace
    admins / editors / viewers cannot enforce 2FA on the rest of the
    tenant. Django staff can flip the same flag from /admin."""
    user = request.user
    tenant = user.tenant
    if tenant is None:
        return Response(
            {"detail": "You are not in a tenant."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if not user.is_tenant_owner:
        return Response(
            {"detail": "Only a tenant owner can change this setting."},
            status=status.HTTP_403_FORBIDDEN,
        )
    value = request.data.get("require_2fa")
    if not isinstance(value, bool):
        return Response(
            {"require_2fa": "Must be a boolean."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    tenant.require_2fa = value
    tenant.save(update_fields=["require_2fa"])
    return Response({"require_2fa": value})
