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

import hashlib
import secrets
import time
from datetime import datetime
from datetime import timezone as dt_timezone
from typing import Optional

from django.conf import settings
from django.contrib.auth import get_user_model, login
from django.core.cache import cache
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.db import transaction
from django_otp.plugins.otp_static.models import StaticDevice, StaticToken
from django_otp.plugins.otp_totp.models import TOTPDevice
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from core.hijack import hijacked_forbidden_response, is_hijacked
from core.csrf import CsrfEnforced
from core.request_data import request_body

from .reauth import locked_response, record_failure, step_up

User = get_user_model()

# OTP token (password → OTP step) — TTL is generous because the token
# carries no privilege beyond "this user just proved their password";
# it must still match a TOTP / recovery code on submission.
OTP_TOKEN_TTL_SECONDS = 15 * 60
# Setup token (forced enrollment when tenant.require_2fa is on) —
# **shorter** TTL because this token alone is enough to enroll an
# attacker-controlled TOTP device on the user's account if it leaks
# (referer, browser history, MITM). 5 minutes balances "user finishes
# enrolling" against the phishing window.
SETUP_TOKEN_TTL_SECONDS = 5 * 60
OTP_TOKEN_SALT = "2fa.otp"
SETUP_TOKEN_SALT = "2fa.setup"
RECOVERY_CODE_COUNT = 10
RECOVERY_CODE_LENGTH = 10
RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
TOTP_CODE_LENGTH = 6


# ---------- Token helpers ----------

def _make_token(user, salt: str) -> str:
    # `n` (nonce) makes each token single-use: see `_consume_token`.
    return TimestampSigner(salt=salt).sign_object({"uid": str(user.pk), "n": secrets.token_urlsafe(12)})


def _token_payload(token: str, salt: str, max_age: int) -> Optional[dict]:
    try:
        payload = TimestampSigner(salt=salt).unsign_object(token, max_age=max_age)
    except (BadSignature, SignatureExpired):
        return None
    if not isinstance(payload, dict) or cache.get(_used_token_key(salt, payload.get("n"))):
        return None
    return payload


def _used_token_key(salt: str, nonce) -> str:
    return f"2fa.used.{salt}.{nonce}"


def _verify_token(token: str, salt: str, max_age: int = OTP_TOKEN_TTL_SECONDS) -> Optional["User"]:
    payload = _token_payload(token, salt, max_age) if isinstance(token, str) else None
    if payload is None:
        return None
    # Inactive accounts never complete a 2FA / forced-setup step.
    return User.objects.filter(pk=payload.get("uid"), is_active=True).first()


def _consume_token(token: str, salt: str, max_age: int) -> bool:
    """Mark a login/setup token as used once it has done its job, so a copy
    leaked from logs or history can't be replayed within its TTL. Returns
    False if another request consumed it first (`cache.add` is atomic)."""
    payload = _token_payload(token, salt, max_age)
    if payload is None:
        return False
    return cache.add(_used_token_key(salt, payload.get("n")), True, timeout=max_age)


def generate_otp_token(user) -> str:
    """Used after a successful password login when the user has 2FA enabled."""
    return _make_token(user, OTP_TOKEN_SALT)


def generate_setup_token(user) -> str:
    """Used when tenant.require_2fa forces an enrollment before the session
    is created; passed to /2fa/setup/ and /2fa/confirm/ in the Authorization
    header."""
    return _make_token(user, SETUP_TOKEN_SALT)


def _mark_session_otp_verified(request, user) -> None:
    """Record in the session that this login passed a second factor
    (django-otp `request.user.is_verified()`). Only login flows call this —
    enrolling a device inside an existing session does not verify it, so a
    stolen session can't enroll its own TOTP and become "verified"."""
    from django_otp import login as otp_login

    device = TOTPDevice.objects.filter(user=user, confirmed=True).first()
    if device is not None:
        otp_login(request, device)


def _user_has_confirmed_2fa(user) -> bool:
    return TOTPDevice.objects.filter(user=user, confirmed=True).exists()


def is_platform_account(user) -> bool:
    """Staff or superuser: cross-tenant powers (god-mode, admin, hijack)."""
    return bool(user.is_staff or user.is_superuser)


def staff_2fa_required(user) -> bool:
    return is_platform_account(user) and settings.STAFF_REQUIRE_2FA


def _user_must_setup_2fa(user) -> bool:
    """The tenant requires 2FA but this user hasn't enrolled yet."""
    if _user_has_confirmed_2fa(user):
        return False
    # Platform staff hold cross-tenant powers (god-mode, hijack): they must
    # enroll regardless of any tenant policy when STAFF_REQUIRE_2FA is on.
    if staff_2fa_required(user):
        return True
    tenant = user.resolved_tenant() if hasattr(user, "resolved_tenant") else None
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
    """Returns True if `code` matched a single-use static token; consumes it.

    Wrapped in `transaction.atomic()` + `select_for_update()` so two
    concurrent /login/otp/ requests with the same code can't both succeed
    by reading the row before either deletes it. The losing request will
    block on the lock until the winning request commits, then re-read
    and find no row -> 401."""
    with transaction.atomic():
        device = StaticDevice.objects.filter(user=user, confirmed=True).first()
        if device is None:
            return False
        token = device.token_set.select_for_update().filter(token=code).first()
        if token is None:
            return False
        token.delete()
        return True


def _verify_totp_atomic(user, code: str) -> bool:
    """Atomic TOTP verify. django-otp's `verify_token` internally bumps
    `last_t` to prevent replay within the same time window — but only if
    we observe the row under a lock. Without `select_for_update`, two
    concurrent requests can both verify against the same `last_t` before
    either persists the bump."""
    with transaction.atomic():
        device = (
            TOTPDevice.objects
            .select_for_update()
            .filter(user=user, confirmed=True)
            .first()
        )
        if device is None:
            return False
        return bool(device.verify_token(code))


# ---------- Resolve the acting user (session OR setup_token) ----------

def _resolve_setup_user(request) -> tuple[Optional["User"], bool]:
    """Returns (user, used_setup_token).

    For setup/confirm called during forced enrollment: accept the
    setup_token via the `X-Setup-Token` header. We can't use
    `Authorization: Bearer …` because the global APIKeyAuthentication
    claims that header for billing API keys. Falls back to the
    authenticated session for the normal opt-in flow.

    The `used_setup_token` flag tells the caller whether we should also
    log the user in after confirming the device (the forced-setup flow)
    or just return the response (the regular opt-in flow where they
    already had a session)."""
    if request.user.is_authenticated:
        return request.user, False
    token = request.META.get("HTTP_X_SETUP_TOKEN", "")
    if token:
        user = _verify_token(token, SETUP_TOKEN_SALT, max_age=SETUP_TOKEN_TTL_SECONDS)
        return user, user is not None
    return None, False


def _setup_unauthorized(request):
    # A setup token that no longer resolves (expired, already used) is a
    # dead link, not an expired session: say so with a stable code.
    if request.META.get("HTTP_X_SETUP_TOKEN"):
        return Response(
            {"detail": "This setup link was already used or has expired. Log in again.", "code": "token_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return Response({"detail": "Authentication required."}, status=status.HTTP_401_UNAUTHORIZED)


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
@permission_classes([CsrfEnforced])
def setup_view(request):
    if is_hijacked(request):
        return hijacked_forbidden_response()
    user, used_setup_token = _resolve_setup_user(request)
    if user is None:
        return _setup_unauthorized(request)
    if _user_has_confirmed_2fa(user):
        return Response(
            {"detail": "Two-factor authentication is already enabled.", "code": "two_factor_already_enabled"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # From a session, /setup/ only generates a pending secret (nothing is
    # active yet); the re-authentication happens in /confirm/.
    if is_platform_account(user) and not _reserve_platform_setup(user):
        # Each setup replaces the pending device (and kills its emailed
        # activation link): cap it so a password holder can't keep doing it.
        return Response(
            {"detail": "Too many two-factor setup attempts. Try again in an hour.", "code": "activation_limit"},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    # Wipe any unconfirmed devices from previous incomplete attempts.
    TOTPDevice.objects.filter(user=user, confirmed=False).delete()
    device = TOTPDevice.objects.create(user=user, name="default", confirmed=False)
    return Response({"otpauth_uri": device.config_url})


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("Confirm2FARequest", fields={
        "code": serializers.CharField(min_length=TOTP_CODE_LENGTH, max_length=TOTP_CODE_LENGTH),
        "current_password": serializers.CharField(required=False),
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
@permission_classes([CsrfEnforced])
def confirm_view(request):
    if is_hijacked(request):
        return hijacked_forbidden_response()
    from .views_auth import _user_payload  # local import to avoid circular

    user, used_setup_token = _resolve_setup_user(request)
    if user is None:
        return _setup_unauthorized(request)
    # Activating an authenticator from a session follows the one
    # re-authentication rule: otherwise a stolen session could enrol its
    # own device and lock the owner out (their next login needs it). The
    # forced-setup path already proved the password at login.
    if not used_setup_token and (denied := step_up(
        request, user, password=request_body(request).get("current_password"),
    )) is not None:
        return denied
    code = (request_body(request).get("code") or "").strip()
    device = TOTPDevice.objects.filter(user=user, confirmed=False).order_by("-id").first()
    if device is None:
        return Response(
            {"detail": "No pending TOTP device. Call /2fa/setup/ first.", "code": "setup_not_started"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not device.verify_token(code):
        return Response(
            {"detail": "Invalid code. Try again.", "code": "invalid_otp"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if used_setup_token and not _consume_token(
        request.META.get("HTTP_X_SETUP_TOKEN", ""), SETUP_TOKEN_SALT, SETUP_TOKEN_TTL_SECONDS,
    ):
        return Response(
            {"detail": "This setup link was already used or has expired. Log in again.", "code": "token_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if is_platform_account(user):
        # A staff/superuser's first device only becomes active from a link
        # emailed to their inbox: a stolen password alone (or a leaked
        # setup token) must not let someone enroll their own authenticator
        # and get an OTP-verified admin/hijack session.
        if not _reserve_activation_mail(user):
            return Response(
                {"detail": "Too many activation emails. Try again in an hour.", "code": "activation_limit"},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        _send_staff_device_activation(request, user, device)
        return Response(
            {"detail": "Check your email to activate two-factor authentication.", "code": "staff_2fa_email_sent"},
            status=status.HTTP_202_ACCEPTED,
        )
    with transaction.atomic():
        device.confirmed = True
        device.save(update_fields=["confirmed"])
        # `_replace_recovery_codes` also marks the StaticDevice confirmed
        # — django-otp requires that for `consume_token` to work later.
        codes = _replace_recovery_codes(user)
        StaticDevice.objects.filter(user=user).update(confirmed=True)

    payload = {"recovery_codes": codes}
    if used_setup_token:
        # Forced-enrollment path: we got here from a setup_token redirect
        # without an active session (typical for Google login + tenant
        # require_2fa). Now that the device is confirmed, complete the
        # login on behalf of the user — otherwise social-only users would
        # have no way to authenticate (no password to retry with).
        user.backend = "allauth.account.auth_backends.AuthenticationBackend"
        login(request, user)
        _mark_session_otp_verified(request, user)
        payload["user"] = _user_payload(user, request=request)
    return Response(payload)


@extend_schema(
    tags=["Auth"],
    responses={
        200: inline_serializer("Status2FAResponse", fields={
            "enabled": serializers.BooleanField(),
            "recovery_codes_remaining": serializers.IntegerField(),
            "tenant_required": serializers.BooleanField(),
            "staff_required": serializers.BooleanField(),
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
        # Platform staff must keep 2FA (STAFF_REQUIRE_2FA): the SPA hides
        # "Disable" and the endpoint refuses it.
        "staff_required": staff_2fa_required(request.user),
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
    if is_hijacked(request):
        return hijacked_forbidden_response()
    user = request.user
    # Tenant enforcement blocks self-disable. Staff has to either lift the
    # tenant flag or remove the user's TOTPDevice via /admin.
    if staff_2fa_required(user):
        return Response(
            {"detail": "Platform staff accounts must keep two-factor authentication.", "code": "staff_2fa_required"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    user_tenant = user.resolved_tenant()
    if user_tenant and getattr(user_tenant, "require_2fa", False):
        return Response(
            {"detail": "Your tenant requires 2FA. Contact a tenant owner to disable enforcement.", "code": "tenant_2fa_required"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not _user_has_confirmed_2fa(user):
        return Response(
            {"detail": "Two-factor authentication is not enabled.", "code": "two_factor_not_enabled"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    body = request_body(request)
    if (denied := step_up(
        request, user, password=body.get("current_password"), otp_code=body.get("code"), otp="totp",
    )) is not None:
        return denied
    with transaction.atomic():
        TOTPDevice.objects.filter(user=user).delete()
        StaticDevice.objects.filter(user=user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("Regenerate2FARequest", fields={
        "current_password": serializers.CharField(required=False, allow_blank=True),
        "code": serializers.CharField(min_length=TOTP_CODE_LENGTH, max_length=TOTP_CODE_LENGTH),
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
    if is_hijacked(request):
        return hijacked_forbidden_response()
    user = request.user
    if not _user_has_confirmed_2fa(user):
        return Response(
            {"detail": "Enable 2FA first.", "code": "two_factor_not_enabled"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # A code from the authenticator, not a recovery code: fresh recovery
    # codes are a second factor of their own (email change accepts them).
    body = request_body(request)
    if (denied := step_up(
        request, user, password=body.get("current_password"), otp_code=body.get("code"), otp="totp",
    )) is not None:
        return denied
    with transaction.atomic():
        # Serialize concurrent regenerations: one batch of 10 survives.
        StaticDevice.objects.select_for_update().filter(user=user).first()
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
@permission_classes([CsrfEnforced])
def login_otp_view(request):
    from .views_auth import _user_payload  # local import to avoid circular

    token = request_body(request).get("otp_token", "")
    code = (request_body(request).get("code") or "").strip()
    user = _verify_token(token, OTP_TOKEN_SALT)
    if user is None:
        return Response(
            {"detail": "Invalid or expired login token. Please log in again.", "code": "token_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # The axes lockout must stop OTP attempts too, not only count them:
    # otherwise a correct code (or a guessed recovery code) still logs in
    # while the account is locked.
    if (locked := locked_response(request, user)) is not None:
        return locked

    # Differentiate by length: TOTP is 6 digits, recovery codes are 10 chars.
    # Both paths must be atomic to prevent two concurrent requests from
    # accepting the same code (TOTP within a 30s window, recovery codes
    # before the row delete commits).
    accepted = False
    if len(code) == TOTP_CODE_LENGTH and code.isdigit():
        accepted = _verify_totp_atomic(user, code)
    elif len(code) == RECOVERY_CODE_LENGTH:
        accepted = _consume_recovery_code(user, code)

    if not accepted:
        # Reuse the axes lockout budget by emitting the same signal as a
        # failed password — credentials keyed on email so it stacks with
        # password failures (5 fails in 30 min → lock).
        record_failure(request, user)
        return Response(
            {"detail": "Invalid code. Please try again.", "code": "invalid_otp"},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if not _consume_token(token, OTP_TOKEN_SALT, OTP_TOKEN_TTL_SECONDS):
        return Response(
            {"detail": "Invalid or expired login token. Please log in again.", "code": "token_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # Pin the auth backend Django expects when login() is called outside
    # `authenticate()` — same backend the password path uses.
    user.backend = "allauth.account.auth_backends.AuthenticationBackend"
    login(request, user)
    _mark_session_otp_verified(request, user)
    return Response(_user_payload(user, request=request))


# ---------- Staff: first device activated by email (opt-in B) ----------

STAFF_ACTIVATION_SALT = "2fa.staff_activate"
STAFF_ACTIVATION_TTL_SECONDS = 30 * 60


def _device_fingerprint(device) -> str:
    # Bound to the device secret: re-running /setup/ creates a new device
    # (new key), which invalidates any earlier activation link.
    return hashlib.sha256(device.key.encode()).hexdigest()[:32]


ACTIVATION_MAILS_PER_HOUR = 3
PLATFORM_SETUPS_PER_HOUR = 5


def _hourly_slot(key: str, limit: int) -> bool:
    """Best-effort hourly counter (exact on Redis; `cache.add` + `incr` can
    overshoot slightly under concurrency on the database cache)."""
    cache.add(key, 0, timeout=3600)
    try:
        return cache.incr(key) <= limit
    except ValueError:  # expired between add and incr
        cache.set(key, 1, timeout=3600)
        return True


def _reserve_platform_setup(user) -> bool:
    return _hourly_slot(f"2fa.platform_setups.{user.pk}", PLATFORM_SETUPS_PER_HOUR)


def _reserve_activation_mail(user) -> bool:
    """At most ACTIVATION_MAILS_PER_HOUR activation emails per account (no
    inbox flooding). Replacing the pending device is capped separately in
    `/setup/` (PLATFORM_SETUPS_PER_HOUR)."""
    return _hourly_slot(f"2fa.activation_mails.{user.pk}", ACTIVATION_MAILS_PER_HOUR)


def _setup_context(request) -> dict:
    """Where the setup came from, shown in the email and on the activation
    page so the owner can tell an enrollment that isn't theirs."""
    from core.client_ip import client_ip

    return {
        "ip": client_ip(getattr(request, "_request", request)) or "",
        "ua": (request.META.get("HTTP_USER_AGENT") or "")[:200],
        "at": int(time.time()),
    }


def _send_staff_device_activation(request, user, device) -> None:
    from core.frontend import frontend_url
    from core.mail import send_mail_quietly

    context = _setup_context(request)
    token = TimestampSigner(salt=STAFF_ACTIVATION_SALT).sign_object(
        {"uid": str(user.pk), "d": str(device.pk), "k": _device_fingerprint(device), "ctx": context}
    )
    # Fragment, not query: the token never reaches server/CDN access logs.
    url = frontend_url(f"/2fa/activate#token={token}")
    when = datetime.fromtimestamp(context["at"], tz=dt_timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    send_mail_quietly(
        subject="Activate two-factor authentication on your Botlya account",
        message=(
            "An authenticator app was just set up for your Botlya staff account:\n\n"
            f"  When: {when}\n"
            f"  IP address: {context['ip'] or 'unknown'}\n"
            f"  Browser: {context['ua'] or 'unknown'}\n\n"
            "If it was you, open this link and press \"Activate\" (valid for 30 minutes; "
            f"it replaces any earlier activation link):\n\n{url}\n\n"
            "If it wasn't you, don't activate it: someone knows your password. "
            "Change it right away and tell a superuser."
        ),
        recipient_list=[user.email],
    )


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("Activate2FARequest", fields={
        "token": serializers.CharField(),
        "preview": serializers.BooleanField(required=False),
    }),
    responses={
        200: inline_serializer("Activate2FAResponse", fields={
            "recovery_codes": serializers.ListField(child=serializers.CharField(), required=False),
            "email": serializers.EmailField(required=False),
            "requested_at": serializers.IntegerField(required=False),
            "ip": serializers.CharField(required=False),
            "user_agent": serializers.CharField(required=False),
        }),
        400: OpenApiResponse(description="Invalid, expired or already used link (`code: token_invalid`)"),
    },
)
@api_view(["POST"])
@permission_classes([CsrfEnforced])
def activate_view(request):
    """Activate a staff/superuser's first TOTP device from the emailed link.
    The device must still be the pending one the link was issued for, so the
    link works once. Doesn't log in: the user signs in with password + code
    afterwards (an OTP-verified session).

    `preview: true` only validates the link and returns where the setup came
    from: the page shows it and activates on an explicit click, so mail
    scanners that open links don't activate anything."""
    if is_hijacked(request):
        return hijacked_forbidden_response()
    invalid = Response(
        {"detail": "This activation link is invalid, expired or already used.", "code": "token_invalid"},
        status=status.HTTP_400_BAD_REQUEST,
    )
    token = request_body(request).get("token")
    if not isinstance(token, str):
        return invalid
    try:
        payload = TimestampSigner(salt=STAFF_ACTIVATION_SALT).unsign_object(
            token, max_age=STAFF_ACTIVATION_TTL_SECONDS,
        )
    except (BadSignature, SignatureExpired):
        return invalid
    preview = request_body(request).get("preview") is True
    with transaction.atomic():
        device = (
            TOTPDevice.objects.select_for_update(of=("self",))
            .filter(pk=payload.get("d"), user_id=payload.get("uid"), user__is_active=True, confirmed=False)
            .select_related("user")
            .first()
        )
        if device is None or not secrets.compare_digest(_device_fingerprint(device), str(payload.get("k"))):
            return invalid
        user = device.user
        # One active authenticator per account (e.g. a superuser already
        # enrolled one another way): never leave two confirmed devices.
        if _user_has_confirmed_2fa(user):
            return invalid
        if preview:
            context = payload.get("ctx") or {}
            return Response({
                "email": user.email,
                "requested_at": context.get("at"),
                "ip": context.get("ip") or "",
                "user_agent": context.get("ua") or "",
            })
        device.confirmed = True
        device.save(update_fields=["confirmed"])
        TOTPDevice.objects.filter(user=user, confirmed=False).delete()
        codes = _replace_recovery_codes(user)
        StaticDevice.objects.filter(user=user).update(confirmed=True)
    return Response({"recovery_codes": codes})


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
    """Flip Tenant.require_2fa. Gated by `TenantMembership.is_owner` —
    workspace admins / editors / viewers cannot enforce 2FA on the rest
    of the tenant. Django staff can flip the same flag from /admin."""
    if is_hijacked(request):
        return hijacked_forbidden_response()
    user = request.user
    tenant = user.resolved_tenant()
    if tenant is None:
        return Response(
            {"detail": "You are not in a tenant."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if not user.is_owner_of(tenant):
        return Response(
            {"detail": "Only a tenant owner can change this setting."},
            status=status.HTTP_403_FORBIDDEN,
        )
    value = request_body(request).get("require_2fa")
    if not isinstance(value, bool):
        return Response(
            {"require_2fa": "Must be a boolean."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # Turning the requirement off weakens every member's login: same
    # re-authentication as other ownership-level changes.
    if tenant.require_2fa and not value and (denied := step_up(
        request, user, password=request_body(request).get("current_password"),
    )) is not None:
        return denied
    tenant.require_2fa = value
    tenant.save(update_fields=["require_2fa"])
    return Response({"require_2fa": value})
