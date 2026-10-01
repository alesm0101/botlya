import hashlib
import logging
import time

from allauth.account.models import EmailAddress, EmailConfirmation, EmailConfirmationHMAC
from axes.handlers.proxy import AxesProxyHandler
from accounts.emails import (
    email_in_use, mark_primary_email_verified, normalize_email, release_pending_claims, revoke_identity_links,
)
from core.csrf import CsrfEnforced
from core.frontend import frontend_url
from core.hijack import hijacked_forbidden_response, is_hijacked
from core.request_data import request_body
from core.mail import send_mail_quietly
from core.models import AuditLog
from django.conf import settings
from django.core.cache import cache
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import EmailValidator
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from drf_spectacular.utils import OpenApiResponse, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from .reauth import locked_response, record_failure

from accounts.models import User

ME_EDITABLE_FIELDS = ("first_name", "last_name")
ME_MAX_NAME_LENGTH = 150

logger = logging.getLogger(__name__)


def _user_payload(user, request=None):
    """Builds the user dict returned by login/me endpoints.

    `role` is the user's role for the *currently active* workspace
    (per WorkspaceMembership), not a global field. `is_tenant_owner`
    is derived from the user's `TenantMembership` for the resolved
    tenant. `request` is used to detect django-hijack sessions so the
    SPA can render the impersonation banner — when present,
    `request.user` is the impersonated target and
    `request.session["hijack_history"]` holds the original (staff)
    user PKs.
    """
    from django.conf import settings as django_settings
    from tenants.models import TenantMembership, Workspace

    workspace = (
        Workspace.objects.select_related("tenant").filter(pk=user.active_workspace_id).first()
        if user.active_workspace_id else None
    )
    # If the active workspace is no longer usable (deactivated, soft-deleted,
    # its tenant deactivated, or no longer reachable by this user), drop it
    # so we re-assign to a reachable one below.
    if workspace is not None and not (
        workspace.active
        and workspace.deleted_at is None
        and workspace.tenant.active
        and (user.is_staff or user.role_for(workspace) is not None or user.is_owner_of(workspace.tenant_id))
    ):
        workspace = None
    # Auto-assign a reachable workspace if none is active yet: first one with
    # a WorkspaceMembership, else one of a tenant the user owns (owners reach
    # every workspace of their tenant without a membership).
    if workspace is None:
        workspace = user.default_workspace()
        if workspace is not None:
            user.active_workspace = workspace
            user.save(update_fields=["active_workspace"])
    # Staff fallback: a staff user without a workspace membership but with a
    # single TenantMembership can still land in some workspace of that tenant.
    if workspace is None and user.is_staff:
        only_tenant = user.resolved_tenant()
        if only_tenant is not None:
            workspace = (
                Workspace.objects.filter(tenant_id=only_tenant.pk, active=True)
                .order_by("created_at")
                .first()
            )
            if workspace is not None:
                user.active_workspace = workspace
                user.save(update_fields=["active_workspace"])

    tenant = workspace.tenant if workspace is not None else user.resolved_tenant()
    role = user.role_for(workspace) if workspace else None
    tenant_membership = None
    if tenant is not None:
        tenant_membership = (
            TenantMembership.objects.filter(user=user, tenant_id=tenant.pk).first()
        )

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

    # Tenant switcher data — full list of tenants the user can switch to.
    # Additive field; the SPA may ignore it until the switcher UI ships.
    user_tenants = list(
        TenantMembership.objects.filter(user=user)
        .select_related("tenant")
        .values("tenant_id", "tenant__name", "tenant__slug", "tenant__public_id", "is_owner")
    )

    return {
        "id": user.id,
        "public_id": user.public_id,
        "username": user.username,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "date_joined": user.date_joined,
        "last_login": user.last_login,
        "role": role,
        "is_tenant_owner": bool(tenant_membership and tenant_membership.is_owner),
        "is_staff": user.is_staff,
        "is_superuser": user.is_superuser,
        "tenant_id": tenant.pk if tenant else None,
        "tenant_name": tenant.name if tenant else None,
        "tenant_slug": tenant.slug if tenant else None,
        "tenant_public_id": tenant.public_id if tenant else None,
        "tenant_require_2fa": bool(tenant.require_2fa) if tenant else False,
        "tenants": [
            {
                "id": t["tenant_id"],
                "name": t["tenant__name"],
                "slug": t["tenant__slug"],
                "public_id": t["tenant__public_id"],
                "is_owner": bool(t["is_owner"]),
            }
            for t in user_tenants
        ],
        "active_workspace_id": workspace.id if workspace else None,
        "active_workspace_name": workspace.name if workspace else None,
        "active_workspace_slug": workspace.slug if workspace else None,
        "ui_locale": user.ui_locale or None,
        "theme": user.theme,
        "has_password": user.has_usable_password(),
        "purge_retention_days": django_settings.PURGE_RETENTION_DAYS,
        "is_hijacked": hijacker_id is not None,
        "hijacker_id": str(hijacker_id) if hijacker_id is not None else None,
        "hijacker_email": hijacker_email,
    }


def axes_lockout_response(request, credentials, *args, **kwargs):
    """Custom lockout response for django-axes."""
    return JsonResponse(
        {"detail": "Too many failed login attempts. Please try again in 30 minutes.", "code": "locked"},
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
            "id": serializers.UUIDField(),
            "public_id": serializers.CharField(),
            "tenant_public_id": serializers.CharField(allow_null=True),
            "tenant_require_2fa": serializers.BooleanField(),
            "username": serializers.CharField(),
            "date_joined": serializers.DateTimeField(),
            "last_login": serializers.DateTimeField(allow_null=True),
            "email": serializers.EmailField(),
            "first_name": serializers.CharField(),
            "last_name": serializers.CharField(),
            "role": serializers.CharField(allow_null=True),
            "is_tenant_owner": serializers.BooleanField(),
            "is_staff": serializers.BooleanField(),
            "is_superuser": serializers.BooleanField(),
            "is_hijacked": serializers.BooleanField(),
            "hijacker_id": serializers.CharField(allow_null=True),
            "hijacker_email": serializers.CharField(allow_null=True),
            "tenant_id": serializers.UUIDField(allow_null=True),
            "tenants": serializers.ListField(
                child=inline_serializer("TenantSwitcherEntry", fields={
                    "id": serializers.UUIDField(),
                    "name": serializers.CharField(),
                    "slug": serializers.CharField(),
                    "public_id": serializers.CharField(),
                    "is_owner": serializers.BooleanField(),
                }),
            ),
            "tenant_name": serializers.CharField(allow_null=True),
            "tenant_slug": serializers.CharField(allow_null=True),
            "active_workspace_id": serializers.UUIDField(allow_null=True),
            "active_workspace_name": serializers.CharField(allow_null=True),
            "active_workspace_slug": serializers.CharField(allow_null=True),
            "ui_locale": serializers.CharField(allow_null=True),
            "theme": serializers.CharField(),
            "has_password": serializers.BooleanField(),
            "purge_retention_days": serializers.IntegerField(),
        }),
        400: OpenApiResponse(description="Missing fields"),
        401: OpenApiResponse(description="Invalid credentials"),
        429: OpenApiResponse(description="Too many failed attempts"),
    },
)
@api_view(["POST"])
@permission_classes([CsrfEnforced])
def login_view(request):
    # Never authenticate / issue 2FA tokens from an impersonated session
    # (the tokens are bearer credentials usable from any client).
    if is_hijacked(request):
        return hijacked_forbidden_response()
    # USERNAME_FIELD is "email" on User, so we pass `email=...` as the
    # credentials key throughout (axes' AXES_USERNAME_FORM_FIELD also
    # defaults to USERNAME_FIELD, so it reads credentials["email"]).
    # Same normalization as every write path (NFKC fold + lowercase), so
    # `ｅｘａｍｐｌｅ.com` logs into `example.com`. A still non-ASCII address
    # can't belong to anyone: it falls through to "invalid credentials".
    raw_email = str(request_body(request).get("email") or "")
    try:
        email = normalize_email(raw_email)
    except DjangoValidationError:
        email = raw_email.strip().lower()
    password = str(request_body(request).get("password") or "")

    if not email or not password:
        return Response(
            {"detail": "Email and password are required.", "code": "required"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if AxesProxyHandler.is_locked(request._request, credentials={"email": email}):
        return Response(
            {"detail": "Too many failed login attempts. Please try again in 30 minutes.", "code": "locked"},
            status=429,
        )

    # Django's request, not DRF's wrapper: axes flags the lockout on the
    # object it receives, and AxesMiddleware reads it from Django's request
    # to answer the 5th failure with the lockout response.
    user = authenticate(request._request, email=email, password=password)
    if user is None:
        return Response(
            {"detail": "Invalid email or password.", "code": "invalid_credentials"},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    # 2FA gate. Three branches:
    #   1. User has 2FA → don't create the session yet; ask for OTP.
    #   2. User has no 2FA but their tenant requires it → forced setup.
    #   3. Otherwise → normal login.
    from . import views_2fa
    if views_2fa._user_has_confirmed_2fa(user):
        return Response(
            {
                "requires_otp": True,
                "otp_token": views_2fa.generate_otp_token(user),
            },
            status=status.HTTP_202_ACCEPTED,
        )
    if views_2fa._user_must_setup_2fa(user):
        return Response(
            {
                "requires_2fa_setup": True,
                "setup_token": views_2fa.generate_setup_token(user),
            },
            status=status.HTTP_202_ACCEPTED,
        )

    login(request, user)
    remember = request_body(request).get("remember", False)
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
            "id": serializers.UUIDField(),
            "public_id": serializers.CharField(),
            "tenant_public_id": serializers.CharField(allow_null=True),
            "tenant_require_2fa": serializers.BooleanField(),
            "username": serializers.CharField(),
            "date_joined": serializers.DateTimeField(),
            "last_login": serializers.DateTimeField(allow_null=True),
            "email": serializers.EmailField(),
            "first_name": serializers.CharField(),
            "last_name": serializers.CharField(),
            "role": serializers.CharField(allow_null=True),
            "is_tenant_owner": serializers.BooleanField(),
            "is_staff": serializers.BooleanField(),
            "is_superuser": serializers.BooleanField(),
            "is_hijacked": serializers.BooleanField(),
            "hijacker_id": serializers.CharField(allow_null=True),
            "hijacker_email": serializers.CharField(allow_null=True),
            "tenant_id": serializers.UUIDField(allow_null=True),
            "tenants": serializers.ListField(
                child=inline_serializer("TenantSwitcherEntry", fields={
                    "id": serializers.UUIDField(),
                    "name": serializers.CharField(),
                    "slug": serializers.CharField(),
                    "public_id": serializers.CharField(),
                    "is_owner": serializers.BooleanField(),
                }),
            ),
            "tenant_name": serializers.CharField(allow_null=True),
            "tenant_slug": serializers.CharField(allow_null=True),
            "active_workspace_id": serializers.UUIDField(allow_null=True),
            "active_workspace_name": serializers.CharField(allow_null=True),
            "active_workspace_slug": serializers.CharField(allow_null=True),
            "ui_locale": serializers.CharField(allow_null=True),
            "theme": serializers.CharField(),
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
            if field not in request_body(request):
                continue
            value = request_body(request).get(field)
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
    ui_locale = request_body(request).get("ui_locale", "")
    request.user.ui_locale = ui_locale
    request.user.save(update_fields=["ui_locale"])
    return Response({"ui_locale": ui_locale})


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("UpdateThemeRequest", fields={
        "theme": serializers.ChoiceField(choices=["system", "light", "dark"]),
    }),
    responses={
        200: inline_serializer("UpdateThemeResponse", fields={
            "theme": serializers.CharField(),
        }),
        400: OpenApiResponse(description="Invalid theme value"),
    },
)
@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def update_theme_view(request):
    theme = request_body(request).get("theme", "")
    valid = {choice[0] for choice in User._meta.get_field("theme").choices}
    if theme not in valid:
        return Response(
            {"theme": f"Must be one of: {', '.join(sorted(valid))}."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    request.user.theme = theme
    request.user.save(update_fields=["theme"])
    return Response({"theme": theme})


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


RESET_MAILS_PER_INBOX = 3
RESET_MAIL_WINDOW_SECONDS = 300


def _reserve_reset_mail_slot(email: str) -> bool:
    """True if another reset mail may go to `email` in the current window."""
    key = "forgot_password_inbox_" + hashlib.sha256(email.encode()).hexdigest()
    cache.add(key, 0, RESET_MAIL_WINDOW_SECONDS)
    try:
        sent = cache.incr(key)
    except ValueError:  # expired between add and incr
        cache.set(key, 1, RESET_MAIL_WINDOW_SECONDS)
        sent = 1
    return sent <= RESET_MAILS_PER_INBOX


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
@permission_classes([CsrfEnforced])
@throttle_classes([ForgotPasswordThrottle])
def forgot_password_view(request):
    data = request_body(request)
    email = data.get("email", "")
    try:
        # Same normalization as every other flow (NFKC, lowercase, ASCII).
        email = normalize_email(email) if isinstance(email, str) else ""
    except DjangoValidationError:
        email = "invalid"  # can't match any account; same 200 response
    if not email:
        return Response(
            {"detail": "Email is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        # Inactive accounts can't log in: don't send them a reset that would
        # "succeed" and still leave them locked out.
        user = User.objects.get(email=email, is_active=True)
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        reset_url = frontend_url(f"/reset-password?uid={uid}&token={token}")
        # Background send: the response must look the same (timing, status)
        # whether or not the account exists, even if SMTP is slow or down.
        # Per-inbox cap: past it we silently skip sending (no 429), so nobody
        # can lock a victim out of resetting — the mails that did go out
        # carry working links.
        if _reserve_reset_mail_slot(email):
            send_mail_quietly(
                subject="Reset your Botlya password",
                message=f"Click the link to reset your password:\n\n{reset_url}",
                recipient_list=[email],
            )
            # Never log the URL: it carries a valid reset token.
            logger.info("Password reset email sent to user %s", user.pk)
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
    if is_hijacked(request):
        return hijacked_forbidden_response()
    has_password = request.user.has_usable_password()
    current = request_body(request).get("current_password", "")
    new = request_body(request).get("new_password", "")
    confirm = request_body(request).get("confirm_password", "")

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

    if not has_password and not _recently_authenticated(request):
        # Setting the *first* password is a credential grant: a stolen
        # session alone must not be able to add one (and then use it to
        # pass the email-change re-authentication).
        return Response(
            {"detail": "For your security, log in again before setting a password.", "code": "reauth_required"},
            status=status.HTTP_403_FORBIDDEN,
        )
    if has_password:
        if (locked := locked_response(request, request.user)) is not None:
            return locked
        if not request.user.check_password(current):
            record_failure(request, request.user)
            return Response(
                {"current_password": "Current password is incorrect.", "code": "current_password_invalid"},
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
@permission_classes([CsrfEnforced])
def reset_password_view(request):
    uid = request_body(request).get("uid", "")
    token = request_body(request).get("token", "")
    new_password = request_body(request).get("new_password", "")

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

    with transaction.atomic():
        user.set_password(new_password)
        user.save()
        # Following an emailed reset link proves control of the inbox: verify
        # the address (activates accounts created by plain staff, and keeps
        # allauth's Google auto-connect from wiping the new password). Other
        # addresses (e.g. a pending email change) are left alone.
        mark_primary_email_verified(user)
    return Response({"detail": "Password has been reset successfully."})


# -------------------- Email change (verification flow) --------------------
#
# Two-step: request -> mail with link -> click on the SPA -> swap.
# Built on top of allauth's EmailAddress + EmailConfirmation so the same
# building blocks (mail template, confirm endpoint, SPA confirmation page)
# are reused when public signup verification ships later. See
# docs/ARCHITECTURE.md "Email verification" for the one-toggle path.

EMAIL_VALIDATOR = EmailValidator()


def _audit_email_change(user, old_email, new_email, revoked=None):
    metadata = {"changed_fields": {"email": {"from": old_email, "to": new_email}}}
    if revoked is not None:
        metadata["revoked"] = revoked
    AuditLog.objects.create(
        user=user, workspace=None,
        action="update", model_name="User",
        object_id=str(user.pk),
        object_repr=new_email,
        metadata=metadata,
    )


def _pending_email_address(user):
    """Return the user's current pending (unverified, non-primary) EmailAddress, or None."""
    return EmailAddress.objects.filter(user=user, primary=False, verified=False).first()


def _log_confirmation_url_for_dev(addr):
    """Print the confirmation URL on its own line so devs can copy it from
    Django logs without dealing with the quoted-printable line wrapping
    of the console email backend (which inserts `=\\n` soft breaks at
    column 76, splitting the URL across lines in the raw MIME output).
    Surrounding markers make the line easy to spot/grep.
    """
    # The URL carries a working confirmation key: dev convenience only.
    if not settings.DEBUG:
        return
    last = (
        EmailConfirmation.objects
        .filter(email_address=addr)
        .order_by("-sent")
        .first()
    )
    if last is None:
        return
    url = frontend_url(f"/confirm-email/{last.key}")
    logger.info(
        "\n>>> EMAIL CONFIRMATION URL <<<\n%s\n>>> END URL <<<", url,
    )


class ResendEmailConfirmationThrottle(UserRateThrottle):
    """3 resends per 5 minutes per user — mirrors ForgotPasswordThrottle."""
    rate = "3/min"

    def parse_rate(self, rate):
        num_requests, _ = super().parse_rate(rate)
        return (num_requests, 300)

    def get_cache_key(self, request, view):
        if not request.user.is_authenticated:
            return None
        return f"resend_email_confirmation_{request.user.pk}"


REAUTH_MAX_AGE_SECONDS = 10 * 60


def _recently_authenticated(request) -> bool:
    auth_time = request.session.get("auth_time")
    return isinstance(auth_time, int) and time.time() - auth_time <= REAUTH_MAX_AGE_SECONDS


@extend_schema(
    tags=["Auth"],
    request=inline_serializer("RequestEmailChangeRequest", fields={
        "current_password": serializers.CharField(required=False),
        "otp_code": serializers.CharField(required=False),
        "new_email": serializers.EmailField(),
    }),
    responses={
        202: inline_serializer("RequestEmailChangeResponse", fields={
            "detail": serializers.CharField(),
            "pending_email": serializers.EmailField(),
        }),
        400: OpenApiResponse(description="Validation error"),
        403: OpenApiResponse(description="Not authenticated"),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def request_email_change_view(request):
    if is_hijacked(request):
        return hijacked_forbidden_response()
    user = request.user
    current = request_body(request).get("current_password", "")
    raw_email = request_body(request).get("new_email", "") or ""
    if not isinstance(raw_email, str):
        return Response({"new_email": "Enter a valid email address.", "code": "email_invalid"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        new_email = normalize_email(raw_email)
    except DjangoValidationError as exc:
        return Response({"new_email": exc.messages[0], "code": "email_non_ascii"}, status=status.HTTP_400_BAD_REQUEST)

    # Re-authentication: the password if the account has one, plus a 2FA
    # code when 2FA is on. An account with neither (Google-only, or created
    # without a password) must have logged in recently — a stolen or
    # unattended session alone can't move the account to another inbox.
    from .views_2fa import (
        RECOVERY_CODE_LENGTH, _consume_recovery_code, _user_has_confirmed_2fa, _verify_totp_atomic,
    )

    has_password = user.has_usable_password()
    has_2fa = _user_has_confirmed_2fa(user)
    otp_code = str(request_body(request).get("otp_code") or "").strip()
    errors = {}
    if has_password and not current:
        errors["current_password"] = "This field is required."
    if has_2fa and not otp_code:
        errors["otp_code"] = "This field is required."
    if not new_email:
        errors["new_email"] = "This field is required."
    if errors:
        return Response({**errors, "code": "required"}, status=status.HTTP_400_BAD_REQUEST)

    if (has_password or has_2fa) and (locked := locked_response(request, user)) is not None:
        return locked
    if has_password and not user.check_password(current):
        record_failure(request, user)
        return Response(
            {"current_password": "Current password is incorrect.", "code": "current_password_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if has_2fa:
        # TOTP or a recovery code (someone who lost the phone can still
        # change their email), same lockout budget as the login OTP step.
        if len(otp_code) == RECOVERY_CODE_LENGTH:
            otp_ok = _consume_recovery_code(user, otp_code.upper())
        else:
            otp_ok = _verify_totp_atomic(user, otp_code)
        if not otp_ok:
            record_failure(request, user)
            return Response(
                {"otp_code": "Invalid code.", "code": "invalid_otp"},
                status=status.HTTP_400_BAD_REQUEST,
            )
    elif not has_password and not _recently_authenticated(request):
        return Response(
            {"detail": "For your security, log in again before changing your email.", "code": "reauth_required"},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        EMAIL_VALIDATOR(new_email)
    except DjangoValidationError:
        return Response(
            {"new_email": "Enter a valid email address.", "code": "email_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if new_email == user.email:
        return Response(
            {"new_email": "New email must differ from the current one.", "code": "email_unchanged"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Uniqueness: same rule as the Django admin — User.email and other
    # users' verified EmailAddress rows, case-insensitive.
    if email_in_use(new_email, exclude_user=user):
        return Response(
            {"new_email": "This email is already in use.", "code": "email_in_use"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        # A new request supersedes any prior pending row for this user.
        EmailAddress.objects.filter(user=user, primary=False, verified=False).delete()
        addr = EmailAddress.objects.create(
            user=user, email=new_email, primary=False, verified=False,
        )
        addr.send_confirmation(request, signup=False)

    _log_confirmation_url_for_dev(addr)
    return Response(
        {"detail": "Confirmation sent.", "pending_email": new_email},
        status=status.HTTP_202_ACCEPTED,
    )


@extend_schema(
    tags=["Auth"],
    responses={200: inline_serializer("PendingEmailResponse", fields={
        "pending_email": serializers.EmailField(allow_null=True),
        "sent_at": serializers.DateTimeField(allow_null=True),
    })},
)
@api_view(["GET", "DELETE"])
@permission_classes([IsAuthenticated])
def pending_email_view(request):
    pending = _pending_email_address(request.user)
    if request.method == "DELETE":
        # Cancelling the user's own email change is theirs to do.
        if is_hijacked(request):
            return hijacked_forbidden_response()
        if pending:
            EmailConfirmation.objects.filter(email_address=pending).delete()
            pending.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    if pending is None:
        return Response({"pending_email": None, "sent_at": None})
    last = (
        EmailConfirmation.objects.filter(email_address=pending)
        .order_by("-sent")
        .first()
    )
    return Response({
        "pending_email": pending.email,
        "sent_at": last.sent if last else None,
    })


@extend_schema(
    tags=["Auth"],
    request=None,
    responses={
        200: inline_serializer("ResendEmailConfirmationResponse", fields={
            "detail": serializers.CharField(),
        }),
        404: OpenApiResponse(description="No pending email change"),
        429: OpenApiResponse(description="Too many resend requests"),
    },
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([ResendEmailConfirmationThrottle])
def resend_email_confirmation_view(request):
    if is_hijacked(request):
        return hijacked_forbidden_response()
    pending = _pending_email_address(request.user)
    if pending is None:
        return Response(
            {"detail": "No pending email change."},
            status=status.HTTP_404_NOT_FOUND,
        )
    pending.send_confirmation(request, signup=False)
    _log_confirmation_url_for_dev(pending)
    return Response({"detail": "Confirmation re-sent."})


@extend_schema(
    tags=["Auth"],
    request=None,
    responses={
        200: inline_serializer("ConfirmEmailResponse", fields={
            "detail": serializers.CharField(),
            "email": serializers.EmailField(),
        }),
        400: OpenApiResponse(description="Invalid or expired key"),
        409: OpenApiResponse(description="Email already in use by another user"),
    },
)
@api_view(["POST"])
@permission_classes([CsrfEnforced])
def confirm_email_view(request, key):
    if is_hijacked(request):
        return hijacked_forbidden_response()
    # Strip quoted-printable soft-break artifacts (`=` mid-key) that may
    # leak in when the user copies the URL from a raw mail body. Allauth
    # keys are lowercase letters + digits (HMAC=False) or url-safe base64
    # without padding (HMAC=True) — neither uses `=`, so stripping is safe.
    key = key.replace("=", "")
    confirmation = EmailConfirmationHMAC.from_key(key)
    if confirmation is None:
        confirmation = EmailConfirmation.objects.filter(key=key).first()
    if confirmation is None:
        return Response(
            {"detail": "Invalid confirmation link.", "code": "invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if confirmation.key_expired():
        return Response(
            {"detail": "This confirmation link has expired.", "code": "expired"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    new_addr = confirmation.email_address
    user = new_addr.user
    new_email = new_addr.email
    # A confirmed link is spent (replaying it would re-run the identity
    # cleanup: end every session, drop Google links…). Inactive accounts
    # can't change their email either.
    if new_addr.verified or not user.is_active:
        return Response(
            {"detail": "Invalid confirmation link.", "code": "invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Race condition guard: another user could have grabbed this email between
    # the request and the confirm.
    if email_in_use(new_email, exclude_user=user):
        return Response(
            {"detail": "This email is already in use.", "code": "email_in_use"},
            status=status.HTTP_409_CONFLICT,
        )

    try:
        with transaction.atomic():
            revoked = _apply_confirmed_email(request, user, new_addr)
    except IntegrityError:
        # Lost a race with another account confirming the same address
        # (case-insensitive unique constraint).
        return Response(
            {"detail": "This email is already in use.", "code": "email_in_use"},
            status=status.HTTP_409_CONFLICT,
        )
    if revoked is None:
        return Response(
            {"detail": "Invalid confirmation link.", "code": "invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return Response({"detail": "Email updated.", "email": new_email})


def _apply_confirmed_email(request, user, new_addr):
    """Body of `confirm_email_view`, run inside its transaction. Returns the
    revocation counts, or None when a concurrent request confirmed first."""
    new_addr = EmailAddress.objects.select_for_update().filter(pk=new_addr.pk, verified=False).first()
    if new_addr is None:
        return None
    new_email = new_addr.email
    old_email = user.email
    # Drop every prior EmailAddress for this user (we don't expose
    # multi-email; clean state) and spend the confirmation.
    EmailAddress.objects.filter(user=user).exclude(pk=new_addr.pk).delete()
    EmailConfirmation.objects.filter(email_address=new_addr).delete()
    new_addr.verified = True
    new_addr.primary = True
    new_addr.save(update_fields=["verified", "primary"])
    user.email = new_email
    user.save(update_fields=["email"])
    # Same cleanup as an admin email change: other users' pending claims on
    # the address go, and the old identity stops working (Google links,
    # other sessions — the confirming session stays if it is this user's).
    release_pending_claims(new_email, owner=user)
    own_session = (
        request.session.session_key
        if request.user.is_authenticated and request.user.pk == user.pk else None
    )
    revoked = revoke_identity_links(user, keep_session_key=own_session)
    _audit_email_change(user, old_email, new_email, revoked=revoked)
    return revoked
