"""Team management endpoints. See docs/plans/86c9dh1wt.md.

Defense-in-depth: every endpoint enforces permissions independently.
The frontend gates UX, but never the security boundary."""

import base64
import hashlib
import logging
import secrets
from binascii import hexlify, unhexlify
from functools import lru_cache
from urllib.parse import quote

from cryptography.fernet import Fernet, InvalidToken

from allauth.account.models import EmailAddress
from django.conf import settings as django_settings

from accounts.emails import release_pending_claims
from core.csrf import CsrfEnforced
from core.request_data import request_body
from core.frontend import frontend_url
from core.hijack import hijacked_forbidden_response, is_hijacked
from django.contrib.auth import get_user_model, login
from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import EmailMessage as DjangoEmailMessage
from django.utils.encoding import force_str
from django.db import IntegrityError, transaction
from django.template.loader import render_to_string
from django.utils import timezone, translation
from django_otp.oath import totp as oath_totp
from django_otp.plugins.otp_static.models import StaticDevice
from django_otp.plugins.otp_totp.models import TOTPDevice
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from tenants.models import TenantMembership, Workspace, WorkspaceMembership

from api.reauth import step_up

from . import audit
from .models import Invite, InviteWorkspaceRole, default_invite_expires_at, generate_invite_token
from .permissions import (
    admin_workspace_ids,
    can_promote_to_tenant_owner,
    can_view_platform_team,
    can_view_workspace_team,
    has_any_team_authority,
    is_owner_of,
    user_tenant_ids,
)
from .serializers import (
    AcceptInviteSerializer,
    InviteContinuationSerializer,
    InviteCreateSerializer,
    InviteReadSerializer,
    MemberPatchSerializer,
    MemberReadSerializer,
)

User = get_user_model()
logger = logging.getLogger(__name__)


class AcceptInviteThrottle(AnonRateThrottle):
    """Public accept-invite endpoint. 10/min/IP."""
    scope = "accept_invite"


class InviteContinuationThrottle(AnonRateThrottle):
    """Token → continuation_id exchange. 10/min/IP."""
    scope = "invite_continuation"


class PendingInviteSetupThrottle(AnonRateThrottle):
    """`pending-invite/2fa-setup/` — generates the QR code. 10/min/IP."""
    scope = "pending_invite_setup"


class PendingInviteConfirmThrottle(AnonRateThrottle):
    """`pending-invite/2fa-confirm/` — TOTP code submission. Tightest
    bucket because this is the brute-force surface (a stolen
    setup_token + a 6-digit code is the attack target). 5/min/IP, plus
    a per-setup_token failed-attempts counter (`PENDING_INVITE_MAX_TOTP_FAILS`)
    that invalidates the cache slot on too many wrong codes."""
    scope = "pending_invite_confirm"


# --------- continuation helpers ---------

CONTINUATION_PREFIX = "invite-continuation:"
CONTINUATION_TTL_SECONDS = 600  # 10 minutes — enough to bounce through /login


def _create_continuation(token: str) -> str:
    """Issue a one-shot, short-lived id that maps back to the invite
    token. Lets the SPA avoid carrying the raw token in `?next=`
    parameters during the login bounce — the continuation lives only
    in the server cache + the URL the user is briefly on."""
    cid = secrets.token_urlsafe(24)
    cache.set(f"{CONTINUATION_PREFIX}{cid}", token, timeout=CONTINUATION_TTL_SECONDS)
    return cid


def _consume_continuation(cid: str) -> "str | None":
    """Atomically claim + read the continuation entry. Single-use by
    design — a leaked continuation id is invalidated as soon as it's
    used.

    Implementation: `cache.add(<consumed-sentinel>)` is the atomic
    operation across Django's cache backends (Redis SETNX, LocMemCache
    explicit no-overwrite). Whoever wins the `add` race is the unique
    consumer; everyone else returns None. The DB-level
    `select_for_update` on the Invite row in `accept_invite` is a
    second line of defense for the case where the continuation cache
    is somehow bypassed (e.g. a custom backend that doesn't honor the
    add semantics).
    """
    if not cid:
        return None
    key = f"{CONTINUATION_PREFIX}{cid}"
    sentinel = f"{key}:consumed"
    if not cache.add(sentinel, 1, timeout=CONTINUATION_TTL_SECONDS):
        return None  # someone else already consumed it
    token = cache.get(key)
    cache.delete(key)
    return token


# --------- pending-invite (deferred creation under tenant 2FA) ---------

PENDING_INVITE_PREFIX = "pending-invite:"
PENDING_INVITE_TTL_SECONDS = 1800  # 30 minutes
PENDING_INVITE_MAX_TOTP_FAILS = 5  # invalidate the slot after this many


@lru_cache(maxsize=1)
def _pending_password_cipher() -> Fernet:
    """Symmetric cipher used to wrap the cached password while the user
    is mid-2FA-setup. We *cannot* keep the password as a hash (we need
    to call create_user() with the raw value), so we encrypt it.

    Key derivation: SHA-256 of `SECRET_KEY` → Fernet base64 key. Anyone
    with the application's `SECRET_KEY` (i.e. the running process) can
    decrypt — that's accepted: the threat we're closing is *cache
    snapshots / heap dumps / Sentry local-var captures / Redis-without-
    TLS dumps* that lack `SECRET_KEY`. With this in place the cached
    blob is opaque ciphertext rather than the plaintext password.
    """
    digest = hashlib.sha256(django_settings.SECRET_KEY.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _wrap_password(plaintext: str) -> str:
    return _pending_password_cipher().encrypt(plaintext.encode()).decode()


def _unwrap_password(ciphertext: str) -> "str | None":
    try:
        return _pending_password_cipher().decrypt(ciphertext.encode()).decode()
    except (InvalidToken, ValueError):
        return None


def _make_otp_secret_hex() -> str:
    """160 bits, the RFC 4226 default that every authenticator app
    handles correctly. Returns hex (matches `TOTPDevice.key` storage)."""
    return hexlify(secrets.token_bytes(20)).decode()


def _otpauth_uri(secret_hex: str, label: str, issuer: str = "Botlya") -> str:
    secret_b32 = base64.b32encode(unhexlify(secret_hex)).decode().rstrip("=")
    return (
        f"otpauth://totp/{quote(issuer)}:{quote(label)}"
        f"?secret={secret_b32}&issuer={quote(issuer)}&period=30&digits=6"
    )


def _verify_totp_code(secret_hex: str, code: str, tolerance: int = 1) -> bool:
    # Reject malformed inputs uniformly *before* any TOTP math so
    # non-numeric, wrong-length, and wrong-but-valid codes share the
    # same fast-fail path (no observable timing branch).
    if not code or len(code) != 6 or not code.isdigit():
        return False
    token_int = int(code)
    key = unhexlify(secret_hex)
    for drift in range(-tolerance, tolerance + 1):
        if oath_totp(key, step=30, t0=0, digits=6, drift=drift) == token_int:
            return True
    return False


def _stash_pending_invite(invite: Invite, password: str, first_name: str, last_name: str) -> str:
    """Defer the creation of the User + TOTP device until 2FA is
    confirmed. Returns a setup_token that the SPA carries through the
    `pending-invite/2fa-{setup,confirm}/` endpoints. Nothing about the
    user lands in the database until `confirm` succeeds — if the
    invitee walks away, the cache entry expires (30min) and the invite
    stays `pending` so a legitimate retry still works.

    The password is Fernet-encrypted before being written to cache so
    a Redis snapshot / heap dump / Sentry local-var capture without
    `SECRET_KEY` cannot read it.
    """
    setup_token = secrets.token_urlsafe(32)
    cache.set(
        f"{PENDING_INVITE_PREFIX}{setup_token}",
        {
            "invite_id": str(invite.pk),
            "email": invite.email,
            "password_enc": _wrap_password(password),
            "first_name": first_name,
            "last_name": last_name,
            "totp_secret": None,  # populated by /pending-invite/2fa-setup/
            "totp_fails": 0,
        },
        timeout=PENDING_INVITE_TTL_SECONDS,
    )
    return setup_token


def _read_pending_invite(setup_token: str) -> "dict | None":
    if not setup_token:
        return None
    return cache.get(f"{PENDING_INVITE_PREFIX}{setup_token}")


def _write_pending_invite(setup_token: str, data: dict) -> None:
    cache.set(
        f"{PENDING_INVITE_PREFIX}{setup_token}",
        data,
        timeout=PENDING_INVITE_TTL_SECONDS,
    )


def _delete_pending_invite(setup_token: str) -> None:
    cache.delete(f"{PENDING_INVITE_PREFIX}{setup_token}")


# --------- helpers ---------

def _serialize_member(
    user,
    *,
    tenant,
    scope_workspace_ids: "set | None" = None,
    owner_user_ids: "set | None" = None,
) -> dict:
    """Serialize a member for the team list / patch response.

    `tenant` (required, a `Tenant` or its id) is the tenant whose ownership
    flag we surface on `is_tenant_owner` — derived from `TenantMembership`.
    Pass `tenant=None` only when no tenant context exists at all (e.g. a
    cross-tenant staff dump); in that case `is_tenant_owner=False`. We made
    it positionally-required-by-keyword to surface the contract — earlier
    revisions defaulted to None silently and any caller forgetting the
    kwarg shipped `is_tenant_owner=False` for everyone.

    `owner_user_ids` is an optional pre-computed set of user ids that
    own `tenant`. When passed, the per-user `is_owner_of` query goes
    away — used by `members_list` to collapse N queries to 1.

    If `scope_workspace_ids` is provided, only memberships in those
    workspaces are emitted. Used on PATCH responses to avoid leaking
    a target user's full cross-workspace membership graph back to a
    workspace admin who only has authority in some of those workspaces.
    Pass None for staff / tenant owner — they see everything in the
    tenant by design.
    """
    # Honor outer `prefetch_related("memberships", ...)` if present
    # (members_list does this); fall back to a per-call select_related
    # for ad-hoc callers like `member_patch` that pass a single user.
    if "memberships" in getattr(user, "_prefetched_objects_cache", {}):
        memberships = user.memberships.all()
    else:
        memberships = user.memberships.select_related("workspace").all()
    if scope_workspace_ids is not None:
        memberships = [m for m in memberships if m.workspace_id in scope_workspace_ids]
    if tenant is None:
        is_owner = False
    elif owner_user_ids is not None:
        is_owner = user.id in owner_user_ids
    else:
        is_owner = is_owner_of(user, tenant)
    return {
        "id": user.id,
        "public_id": user.public_id,
        "email": user.email,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_tenant_owner": is_owner,
        # Platform staff/superuser accounts: only superusers may change them
        # (`protected_account`). Lets the SPA hide Edit/Remove on those rows.
        "is_protected": user.is_staff or user.is_superuser,
        "is_active": user.is_active,
        "last_login": user.last_login,
        "memberships": [
            {
                "workspace_id": m.workspace_id,
                "workspace_name": m.workspace.name,
                "role": m.role,
            }
            for m in memberships
        ],
    }


def _resolve_workspace_param(request) -> "Workspace | None":
    wid = request.GET.get("workspace") or request.query_params.get("workspace")
    if not wid:
        return None
    try:
        return Workspace.objects.get(pk=wid)
    except (Workspace.DoesNotExist, ValueError, TypeError):
        return None


def _tenant_workspace_ids(tenant_id) -> set:
    """All workspace ids that belong to `tenant_id`. Used as the
    `scope_workspace_ids` passed to `_serialize_member` for staff and
    tenant-owner callers — they legitimately see the FULL graph of
    the tenant, but NOT cross-tenant. Without an explicit set the
    serializer would emit the target's WorkspaceMembership rows in
    other tenants too. `Workspace.objects` already filters out
    soft-deleted rows via SoftDeleteManager."""
    return set(
        Workspace.objects.filter(tenant_id=tenant_id)
        .values_list("id", flat=True)
    )


def _has_team_authority(caller) -> bool:
    """True when the caller can read any member detail in their tenant.

    Used as a top-level gate on per-member endpoints (PATCH/DELETE) so a
    plain editor/viewer in the same tenant cannot use them as a covert
    enumeration / read channel for member metadata they shouldn't see.

    Delegates to `has_any_team_authority` which returns a boolean
    *without* enumerating workspaces — `admin_workspace_ids` now
    requires an explicit `tenant=` kwarg and is reserved for the
    actual mutation scope.
    """
    return has_any_team_authority(caller)


def _protected_account_response(caller, target):
    """Staff/superuser accounts are managed by superusers only (same rule as
    the Django admin): plain staff and tenant admins can't change their
    roles or memberships. Editing your own account isn't covered here."""
    if caller.is_superuser or caller.pk == target.pk:
        return None
    if target.is_staff or target.is_superuser:
        return Response(
            {
                "detail": "Platform staff accounts can only be managed by a superuser.",
                "code": "protected_account",
            },
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


def _caller_tenant_id(request) -> "str | None":
    """The tenant the caller is working in. For platform staff it is the
    tenant of the active workspace — the one they're looking at in the SPA
    (`request.tenant` stays membership-based on purpose, see ARCHITECTURE
    "Staff tenant context"). For everyone else `request.tenant`. None for
    anonymous users and staff without an active workspace."""
    user = getattr(request, "user", None)
    workspace = getattr(request, "workspace", None)
    # Staff: the active workspace's tenant wins. `request.tenant` falls back
    # to the user's single membership, which may be another tenant than the
    # one on screen.
    if user is not None and user.is_staff and workspace is not None:
        return workspace.tenant_id
    tenant = getattr(request, "tenant", None)
    return tenant.pk if tenant is not None else None


# --------- members ---------

@extend_schema(
    tags=["Team"],
    parameters=[OpenApiParameter("workspace", str, required=False)],
    responses={200: MemberReadSerializer(many=True)},
)
@api_view(["GET"])
@permission_classes([IsAuthenticated])
def members_list(request):
    """List team members.

    With `?workspace=<id>`: members of that workspace + tenant owners of
    its tenant (badge). Permission: can_view_workspace_team.
    Without param: all users in the caller's tenant. Permission:
    can_view_platform_team.
    """
    user = request.user
    workspace = _resolve_workspace_param(request)

    if workspace is not None:
        if not can_view_workspace_team(user, workspace):
            return Response(status=status.HTTP_403_FORBIDDEN)
        # Users with explicit membership in this workspace.
        member_ids = set(
            WorkspaceMembership.objects.filter(workspace=workspace)
            .values_list("user_id", flat=True)
        )
        # Tenant owners of this workspace's tenant — implicit access.
        owner_ids = set(
            TenantMembership.objects.filter(
                tenant_id=workspace.tenant_id, is_owner=True,
            ).values_list("user_id", flat=True)
        )
        tenant_id = workspace.tenant_id
        users_qs = User.objects.filter(id__in=member_ids | owner_ids)
    else:
        tenant_id = _caller_tenant_id(request)
        # Gate the platform tab on owner-of-THIS-tenant authority. The
        # default `can_view_platform_team(user)` (no tenant kwarg) means
        # "owns *any* tenant?", which would let an owner of A who is
        # only a member of B see B's platform roster after switching
        # active workspace to B. Scope the check to the active tenant.
        if not can_view_platform_team(user, tenant=tenant_id):
            return Response(status=status.HTTP_403_FORBIDDEN)
        if tenant_id is None:
            return Response([])
        member_user_ids = TenantMembership.objects.filter(
            tenant_id=tenant_id,
        ).values_list("user_id", flat=True)
        owner_ids = set(
            TenantMembership.objects.filter(
                tenant_id=tenant_id, is_owner=True,
            ).values_list("user_id", flat=True)
        )
        users_qs = User.objects.filter(id__in=member_user_ids)

    # Prefetch memberships with their workspace in a single batch so
    # `_serialize_member` doesn't re-query per user. Pre-computing
    # `owner_ids` here lets the serializer answer the is_tenant_owner
    # flag without N extra `TenantMembership.exists()` calls.
    from django.db.models import Prefetch

    users = (
        users_qs
        .prefetch_related(
            Prefetch(
                "memberships",
                queryset=WorkspaceMembership.objects.select_related("workspace"),
            )
        )
        .order_by("email")
    )

    # `WorkspaceMembership` rows in workspaces of OTHER tenants must
    # NOT leak via the team list. There are two filtering tiers:
    #
    # - Tenant owners and staff: get the FULL tenant graph for the
    #   tenant they're listing, but NOT cross-tenant. We pass the
    #   complete set of workspace ids in `tenant_id` so the
    #   serializer drops any membership row whose `workspace_id` is
    #   outside that tenant. (A multi-tenant target would otherwise
    #   show their workspace memberships in tenant B to an owner of A.)
    # - Workspace admins: narrower scope — only workspaces they
    #   themselves administer in this tenant.
    #
    # `owner_ids` is already precomputed above (used for is_owner
    # propagation in the serializer), so reuse it here rather than
    # firing another `TenantMembership.exists()` for the caller.
    if user.is_staff or user.id in owner_ids:
        scope_workspace_ids = _tenant_workspace_ids(tenant_id)
    else:
        scope_workspace_ids = admin_workspace_ids(user, tenant=tenant_id)

    return Response([
        _serialize_member(
            u, tenant=tenant_id,
            owner_user_ids=owner_ids,
            scope_workspace_ids=scope_workspace_ids,
        )
        for u in users
    ])


@extend_schema(
    tags=["Team"],
    request=MemberPatchSerializer,
    responses={200: MemberReadSerializer},
)
@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def member_patch(request, user_id):
    """Edit a member's role / memberships.

    Top-level gate: caller must have some team authority (staff, tenant
    owner, or workspace admin somewhere) — plain viewers/editors are
    rejected before any DB read so the endpoint can't be used as a
    covert read channel.

    - Setting `is_tenant_owner` requires can_promote_to_tenant_owner.
    - Setting `memberships` only allowed for workspaces inside the
      caller's `admin_workspace_ids`.
    - Memberships in workspaces outside that scope are PRESERVED — the
      caller can't accidentally remove access they can't see.
    - Wrapped in atomic + select_for_update on the target row, so
      parallel patches that race the last-owner check serialize.
    """
    caller = request.user
    if not _has_team_authority(caller):
        return Response(status=status.HTTP_403_FORBIDDEN)

    serializer = MemberPatchSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    payload = serializer.validated_data

    # Reject empty payloads — the endpoint must not double as a covert
    # read channel. A workspace admin who wants to *see* a target user's
    # full record can use the list endpoint, which already gates by
    # workspace scope.
    if not payload:
        return Response(
            {"detail": "Specify is_tenant_owner or memberships to update."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Mirror `member_delete`'s tenant resolution: prefer the explicit
    # `?workspace=<id>` param when given (lets staff without an
    # active_workspace operate on a specific tenant) and fall back to
    # the caller's active tenant. Without this parity, staff could
    # DELETE via `?workspace=` but never PATCH the same membership.
    workspace_param = _resolve_workspace_param(request)
    tenant_id = (
        workspace_param.tenant_id if workspace_param is not None
        else _caller_tenant_id(request)
    )
    # `admin_workspace_ids(caller, tenant=None)` now returns an empty set
    # (closed in this PR to stop multi-tenant staff from fanning out to
    # every tenant they belong to). Require an explicit tenant context
    # before going further so the failure mode is a clean 400 instead of
    # an opaque "you can only edit memberships in workspaces you
    # administer" 403 against an empty scope. `code` is a stable
    # machine-readable identifier so the SPA can localize without
    # parsing the English `detail`.
    if tenant_id is None:
        return Response(
            {
                "detail": "No active tenant; activate a workspace first.",
                "code": "no_active_tenant",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        # Serialize all ownership mutations against the same tenant on a
        # single row lock so two concurrent demotions can't deadlock on
        # the other-owners FOR UPDATE scan. Cheap (one indexed row) and
        # only happens inside the atomic block.
        if "is_tenant_owner" in payload:
            from tenants.models import Tenant

            list(
                Tenant.objects.select_for_update(of=("self",))
                .filter(pk=tenant_id).values_list("pk", flat=True)
            )

        target = (
            User.objects.select_for_update()
            .filter(pk=user_id)
            .first()
        )
        if target is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        # Same-tenant check: caller's active tenant must overlap with one of
        # target's memberships. Staff bypasses.
        if not caller.is_staff:
            if not TenantMembership.objects.filter(
                user=target, tenant_id=tenant_id,
            ).exists():
                return Response(status=status.HTTP_404_NOT_FOUND)
        # After the same-tenant 404, so the 403 doesn't reveal which ids in
        # other tenants are platform accounts.
        protected = _protected_account_response(caller, target)
        if protected is not None:
            return protected

        changed: dict = {}
        # `order_by()` strips the default Meta.ordering, which joins to
        # `tenants_tenant` / `accounts_user`. Without that strip a
        # `select_for_update().first()` locks rows in both joined tables
        # and parallel demotions deadlock on `tenants_tenant`.
        target_membership = (
            TenantMembership.objects.select_for_update(of=("self",))
            .filter(user=target, tenant_id=tenant_id)
            .order_by()
            .first()
        )

        if "is_tenant_owner" in payload:
            if is_hijacked(request):
                return hijacked_forbidden_response()
            if not can_promote_to_tenant_owner(caller, tenant=tenant_id):
                return Response(
                    {
                        "detail": "Only tenant owners or superusers can change ownership.",
                        "code": "owner_promote_forbidden",
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            if target_membership is None:
                return Response(
                    {"detail": "Target user has no membership in this tenant."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            new_value = bool(payload["is_tenant_owner"])
            # Ownership changes re-authenticate the caller (api.reauth):
            # a stolen owner session can't hand the tenant to someone else.
            if new_value != target_membership.is_owner and (
                denied := step_up(request, caller, password=request_body(request).get("current_password"))
            ) is not None:
                return denied
            # Last-owner guard: refuse demoting the sole owner. Inside the
            # atomic block, with select_for_update on the target's membership,
            # two parallel demotions of the two remaining owners serialize and
            # the second one fails this check.
            if not new_value and target_membership.is_owner:
                # Lock only the `tenant_memberships` rows — joining to
                # `accounts_user` for the `is_active` check inside the
                # `SELECT FOR UPDATE` makes Postgres lock both tables
                # (the JOIN expands the FROM list), which deadlocks when
                # two parallel demotions overlap on the user row(s).
                # Filter by is_owner first under the lock; then check
                # is_active in a second cheap read.
                other_owner_ids = list(
                    TenantMembership.objects.select_for_update(of=("self",))
                    .filter(tenant_id=tenant_id, is_owner=True)
                    .exclude(user=target)
                    .values_list("user_id", flat=True)
                )
                others = User.objects.filter(
                    pk__in=other_owner_ids, is_active=True,
                ).exists()
                if not others:
                    return Response(
                        {"detail": "Cannot demote the last owner of this tenant."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            if target_membership.is_owner != new_value:
                changed["is_tenant_owner"] = {"from": target_membership.is_owner, "to": new_value}
                target_membership.is_owner = new_value
                target_membership.save(update_fields=["is_owner"])

        if "memberships" in payload:
            scope = admin_workspace_ids(caller, tenant=tenant_id)
            # Desired state per workspace: ws_id -> role.
            desired: dict = {m["workspace_id"]: m["role"] for m in payload["memberships"]}

            # Reject any workspace outside caller's admin scope.
            if not set(desired.keys()).issubset(scope):
                return Response(
                    {"detail": "You can only edit memberships in workspaces you administer."},
                    status=status.HTTP_403_FORBIDDEN,
                )

            # Reconcile only memberships in workspaces the caller can admin.
            existing = {
                m.workspace_id: m
                for m in WorkspaceMembership.objects.filter(
                    user=target, workspace_id__in=scope,
                ).select_related("workspace")
            }
            for ws_id, role in desired.items():
                if ws_id in existing:
                    membership = existing[ws_id]
                    if membership.role != role:
                        old_role = membership.role
                        membership.role = role
                        membership.save(update_fields=["role"])
                        audit.log_membership_removed(caller, target, membership.workspace, old_role)
                        audit.log_membership_added(caller, target, membership.workspace, role)
                else:
                    workspace = Workspace.objects.get(pk=ws_id)
                    WorkspaceMembership.objects.create(
                        user=target, workspace=workspace, role=role,
                    )
                    audit.log_membership_added(caller, target, workspace, role)
            # Drop memberships in admin-scope workspaces not in `desired`.
            for ws_id, membership in existing.items():
                if ws_id not in desired:
                    audit.log_membership_removed(caller, target, membership.workspace, membership.role)
                    membership.delete()

        if changed:
            audit.log_member_role_changed(caller, target, changed)

        target.refresh_from_db()
        # Staff / tenant owner see the full TENANT graph; everyone else
        # sees only memberships in workspaces they administer. Tenant
        # scope (not None scope) is required so a multi-tenant target's
        # rows in OTHER tenants don't leak through. Shared helper —
        # the listing endpoint applies the exact same rule.
        if caller.is_staff or is_owner_of(caller, tenant_id):
            scope = _tenant_workspace_ids(tenant_id)
        else:
            scope = admin_workspace_ids(caller, tenant=tenant_id)
        return Response(
            _serialize_member(target, tenant=tenant_id, scope_workspace_ids=scope)
        )


@extend_schema(
    tags=["Team"],
    parameters=[OpenApiParameter("workspace", str, required=False)],
    responses={204: OpenApiResponse(description="Removed")},
)
@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def member_delete(request, user_id):
    """Remove a member.

    With `?workspace=<id>`: drop only the WorkspaceMembership for that
    workspace. The user keeps memberships in other workspaces.
    Permission: workspace_id ∈ admin_workspace_ids(caller).

    Without param: full tenant removal — drop the TenantMembership for
    the caller's active tenant plus every WorkspaceMembership of the
    target in workspaces of that tenant. Other tenants the target
    belongs to are NOT touched. Permission: can_view_platform_team.
    Last-tenant-owner guard fires (race-safe via select_for_update on
    target + remaining owners).
    """
    caller = request.user
    if not _has_team_authority(caller):
        return Response(status=status.HTTP_403_FORBIDDEN)

    workspace = _resolve_workspace_param(request)
    tenant_id = workspace.tenant_id if workspace is not None else _caller_tenant_id(request)
    # Same guard as `member_patch`: refuse the mutation cleanly when we
    # can't resolve which tenant the caller is operating on. Without
    # this, `admin_workspace_ids(caller, tenant=None)` returns an empty
    # set and the workspace path would 403 anyway — but staff would
    # have skated past the same-tenant check and produced a confusing
    # 204 on a workspace they couldn't actually administer.
    if tenant_id is None:
        return Response(
            {
                "detail": "No active tenant; activate a workspace first.",
                "code": "no_active_tenant",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        target = (
            User.objects.select_for_update()
            .filter(pk=user_id)
            .first()
        )
        if target is None:
            return Response(status=status.HTTP_404_NOT_FOUND)
        # Same-tenant check: target must have a membership in the tenant
        # the caller is acting on. Staff bypass.
        if not caller.is_staff:
            if not TenantMembership.objects.filter(
                user=target, tenant_id=tenant_id,
            ).exists():
                return Response(status=status.HTTP_404_NOT_FOUND)
        # After the same-tenant 404, so the 403 doesn't reveal which ids in
        # other tenants are platform accounts.
        protected = _protected_account_response(caller, target)
        if protected is not None:
            return protected
        if target.pk == caller.pk:
            return Response(
                {"detail": "Use the delete-account flow to remove yourself."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if workspace is not None:
            if workspace.id not in admin_workspace_ids(caller, tenant=tenant_id):
                return Response(status=status.HTTP_403_FORBIDDEN)
            membership = WorkspaceMembership.objects.filter(
                user=target, workspace=workspace,
            ).first()
            if membership is None:
                return Response(status=status.HTTP_204_NO_CONTENT)
            audit.log_membership_removed(caller, target, workspace, membership.role)
            membership.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)

        # Tenant-scope removal.
        if not can_view_platform_team(caller, tenant=tenant_id):
            return Response(status=status.HTTP_403_FORBIDDEN)

        target_tm = (
            TenantMembership.objects.select_for_update(of=("self",))
            .filter(user=target, tenant_id=tenant_id)
            .order_by()
            .first()
        )
        if target_tm is None:
            # Nothing to remove in this tenant.
            return Response(status=status.HTTP_204_NO_CONTENT)

        if target_tm.is_owner:
            # Removing an owner is an ownership change: same authority as
            # promoting/demoting (superusers or owners of this tenant), and
            # never from an impersonated session.
            if is_hijacked(request):
                return hijacked_forbidden_response()
            if not can_promote_to_tenant_owner(caller, tenant=tenant_id):
                return Response(
                    {
                        "detail": "Only tenant owners or superusers can remove an owner.",
                        "code": "owner_remove_forbidden",
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            if (denied := step_up(
                request, caller, password=request_body(request).get("current_password"),
            )) is not None:
                return denied
            other_owner_ids = list(
                TenantMembership.objects.select_for_update(of=("self",))
                .filter(tenant_id=tenant_id, is_owner=True)
                .exclude(user=target)
                .values_list("user_id", flat=True)
            )
            others = User.objects.filter(
                pk__in=other_owner_ids, is_active=True,
            ).exists()
            if not others:
                return Response(
                    {"detail": "Cannot remove the last owner of this tenant."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Drop the target's workspace memberships in workspaces of this tenant.
        workspaces_in_tenant = WorkspaceMembership.objects.filter(
            user=target, workspace__tenant_id=tenant_id,
        ).select_related("workspace")
        for m in workspaces_in_tenant:
            audit.log_membership_removed(caller, target, m.workspace, m.role)
            m.delete()
        # Drop the tenant membership itself. Other tenants the target
        # belongs to are intentionally preserved.
        target_tm.delete()
        # Clear active_workspace if it was in this tenant — otherwise the
        # next request would resolve to a tenant the user no longer
        # belongs to.
        if target.active_workspace_id is not None and (
            getattr(target.active_workspace, "tenant_id", None) == tenant_id
        ):
            target.active_workspace = None
            target.save(update_fields=["active_workspace"])
        audit.log_member_removed_from_tenant(caller, target, tenant_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


# --------- invites ---------

class _EightbitEmailMessage(DjangoEmailMessage):
    """EmailMessage variant that forces 8bit Content-Transfer-Encoding
    on the body so long URLs are not QP-mangled.

    Django's default `EmailMessage._add_bodies` calls
    `set_content(body, charset='utf-8')` which — per Python's new email
    API — defaults the transfer encoding to `quoted-printable` for any
    utf-8 text body. QP wraps lines at 76 chars (inserting a soft
    `=\\n` break) and escapes literal `=` as `=3D`. Both transformations
    are invisible when the recipient's mail client decodes QP, but if
    the raw body is ever read without decoding (console backend logs,
    plain-text mail readers, copy-paste from source view, certain
    archive tools) the URL is broken — `?token=ABC=DEF` becomes
    `?token=3DABC=\\nDEF`.

    8bit transfer encoding is standard since RFC 6152 (2011) and
    supported by every modern SMTP server / mail client. Passing
    `cte='8bit'` to `set_content` keeps the body byte-for-byte
    identical with what we wrote in the template.
    """

    def _add_bodies(self, msg):
        if self.body or not self.attachments:
            encoding = self.encoding or django_settings.DEFAULT_CHARSET
            body = force_str(self.body or "", encoding=encoding, errors="surrogateescape")
            msg.set_content(body, subtype=self.content_subtype, charset=encoding, cte="8bit")


def _send_invite_email(invite: Invite, request) -> None:
    """Best-effort delivery — failure is logged, not surfaced to the user.

    Rendered under `LANGUAGE_CODE` (project default) regardless of which
    locale the inviting admin is using. The invitee is a stranger; their
    own preference is unknown until they accept.

    Uses `_EightbitEmailMessage` so the accept URL survives transport
    intact — see the class docstring.
    """
    try:
        accept_url = frontend_url(f"/accept-invite?token={invite.token}")
        ctx = {
            "tenant_name": invite.tenant.name,
            "inviter_name": (invite.invited_by.email if invite.invited_by else "An admin"),
            "accept_url": accept_url,
        }
        with translation.override(django_settings.LANGUAGE_CODE):
            subject = render_to_string("team/invite_email_subject.txt", ctx).strip()
            body = render_to_string("team/invite_email_message.txt", ctx)
        msg = _EightbitEmailMessage(
            subject=subject,
            body=body,
            from_email=django_settings.DEFAULT_FROM_EMAIL,
            to=[invite.email],
        )
        msg.send(fail_silently=False)
    except Exception:  # noqa: BLE001
        logger.warning("Invite email delivery failed for %s", invite.email, exc_info=True)


@extend_schema(
    tags=["Team"],
    parameters=[OpenApiParameter("workspace", str, required=False)],
    request=InviteCreateSerializer,
    responses={200: InviteReadSerializer(many=True), 201: InviteReadSerializer},
)
@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def invites_list_create(request):
    caller = request.user

    if request.method == "GET":
        workspace = _resolve_workspace_param(request)
        if workspace is not None:
            if not can_view_workspace_team(caller, workspace):
                return Response(status=status.HTTP_403_FORBIDDEN)
            invites = Invite.objects.filter(
                tenant_id=workspace.tenant_id,
                status="pending",
                workspace_roles__workspace_id=workspace.id,
            ).distinct().prefetch_related("workspace_roles__workspace", "invited_by")
        else:
            caller_tenant_id = _caller_tenant_id(request)
            if not can_view_platform_team(caller, tenant=caller_tenant_id):
                return Response(status=status.HTTP_403_FORBIDDEN)
            if caller_tenant_id is None:
                return Response([])
            invites = Invite.objects.filter(
                tenant_id=caller_tenant_id, status="pending",
            ).prefetch_related("workspace_roles__workspace", "invited_by")
        return Response(InviteReadSerializer(invites, many=True).data)

    # POST: create invite.
    target_tenant_id = _caller_tenant_id(request)
    if target_tenant_id is None and not caller.is_staff:
        return Response(status=status.HTTP_403_FORBIDDEN)

    serializer = InviteCreateSerializer(data=request.data)
    if not serializer.is_valid():
        # Top-level `code` for the email rules the SPA translates (same
        # codes as the email-change flow).
        email_codes = [e.code for e in serializer.errors.get("email", []) if hasattr(e, "code")]
        code = {"email_non_ascii": "email_non_ascii", "invalid": "email_invalid"}.get(
            email_codes[0] if email_codes else "", None,
        )
        return Response(
            {**serializer.errors, **({"code": code} if code else {})},
            status=status.HTTP_400_BAD_REQUEST,
        )
    payload = serializer.validated_data

    email = payload["email"]  # normalized by InviteCreateSerializer
    is_owner = bool(payload.get("is_tenant_owner", False))
    memberships = payload.get("memberships", [])

    # Permission checks.
    if is_owner and is_hijacked(request):
        return hijacked_forbidden_response()
    if is_owner and not can_promote_to_tenant_owner(caller, tenant=target_tenant_id):
        return Response(
            {"is_tenant_owner": "You cannot promote to tenant owner.", "code": "owner_promote_forbidden"},
            status=status.HTTP_403_FORBIDDEN,
        )
    if is_owner and (denied := step_up(
        request, caller, password=request_body(request).get("current_password"),
    )) is not None:
        return denied

    if not is_owner and not memberships:
        return Response(
            {"detail": "Specify at least one workspace membership or set is_tenant_owner=true."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    workspace_ids = [m["workspace_id"] for m in memberships]
    workspaces = list(Workspace.objects.filter(pk__in=workspace_ids))
    if len(workspaces) != len(set(workspace_ids)):
        return Response(
            {"memberships": "One or more workspace_ids are invalid."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # All workspaces must belong to the caller's active tenant (no cross-tenant).
    if any(w.tenant_id != target_tenant_id for w in workspaces):
        return Response(
            {"memberships": "Workspaces must belong to your tenant."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # Caller must admin every workspace they invite to.
    scope = admin_workspace_ids(caller, tenant=target_tenant_id)
    if any(w.id not in scope for w in workspaces):
        return Response(
            {"memberships": "You can only invite to workspaces you administer."},
            status=status.HTTP_403_FORBIDDEN,
        )

    # Email already a member of THIS tenant?
    if User.objects.filter(
        email__iexact=email, tenant_memberships__tenant_id=target_tenant_id,
    ).exists():
        return Response(
            {"email": "An account with this email already belongs to your tenant.", "code": "member_exists"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Pending invite already exists?
    if Invite.objects.filter(
        tenant_id=target_tenant_id, email=email, status="pending",
    ).exists():
        return Response(
            {"email": "A pending invite for this email already exists.", "code": "invite_pending_exists"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        invite = Invite.objects.create(
            tenant_id=target_tenant_id,
            email=email,
            is_tenant_owner=is_owner,
            invited_by=caller,
        )
        for m in memberships:
            InviteWorkspaceRole.objects.create(
                invite=invite,
                workspace_id=m["workspace_id"],
                role=m["role"],
            )
        audit.log_invite_created(caller, invite)

    _send_invite_email(invite, request)
    invite = Invite.objects.prefetch_related("workspace_roles__workspace", "invited_by").get(pk=invite.pk)
    return Response(InviteReadSerializer(invite).data, status=status.HTTP_201_CREATED)


@extend_schema(tags=["Team"], request=None, responses={204: OpenApiResponse()})
@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def invite_revoke(request, invite_id):
    invite = Invite.objects.filter(pk=invite_id).first()
    if invite is None:
        return Response(status=status.HTTP_404_NOT_FOUND)
    caller = request.user
    if invite.tenant_id not in user_tenant_ids(caller) and not caller.is_staff:
        return Response(status=status.HTTP_404_NOT_FOUND)

    # Visibility check: same as list (workspace overlap or platform).
    can_view_platform = can_view_platform_team(caller, tenant=invite.tenant_id)
    workspace_ids_in_invite = set(
        invite.workspace_roles.values_list("workspace_id", flat=True),
    )
    overlaps_admin_scope = bool(
        workspace_ids_in_invite & admin_workspace_ids(caller, tenant=invite.tenant_id)
    )
    if not (can_view_platform or overlaps_admin_scope):
        return Response(status=status.HTTP_403_FORBIDDEN)

    if invite.status != "pending":
        return Response(
            {"detail": "Invite is not pending."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    invite.status = "revoked"
    invite.save(update_fields=["status"])
    audit.log_invite_revoked(caller, invite)
    return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(
    tags=["Team"],
    request=None,
    responses={200: InviteReadSerializer},
)
@api_view(["POST"])
@permission_classes([IsAuthenticated])
def invite_resend(request, invite_id):
    invite = Invite.objects.filter(pk=invite_id).first()
    if invite is None:
        return Response(status=status.HTTP_404_NOT_FOUND)
    caller = request.user
    if invite.tenant_id not in user_tenant_ids(caller) and not caller.is_staff:
        return Response(status=status.HTTP_404_NOT_FOUND)

    can_view_platform = can_view_platform_team(caller, tenant=invite.tenant_id)
    workspace_ids_in_invite = set(
        invite.workspace_roles.values_list("workspace_id", flat=True),
    )
    overlaps_admin_scope = bool(
        workspace_ids_in_invite & admin_workspace_ids(caller, tenant=invite.tenant_id)
    )
    if not (can_view_platform or overlaps_admin_scope):
        return Response(status=status.HTTP_403_FORBIDDEN)

    # Owner-grant invites carry tenant-level authority. Only tenant
    # owners / staff can refresh them — a workspace admin who happens
    # to share a workspace with the invite must NOT be able to extend
    # the lifetime of an owner-grant indefinitely (phishing surface
    # widening flagged by the adversarial review). `code` lets the SPA
    # distinguish this 403 from the generic scope-mismatch 403 above.
    if invite.is_tenant_owner and is_hijacked(request):
        return hijacked_forbidden_response()
    if invite.is_tenant_owner and not can_promote_to_tenant_owner(
        caller, tenant=invite.tenant_id,
    ):
        return Response(
            {
                "detail": "Only tenant owners or superusers can refresh owner invites.",
                "code": "owner_invite_admin_forbidden",
            },
            status=status.HTTP_403_FORBIDDEN,
        )
    if invite.is_tenant_owner and (denied := step_up(
        request, caller, password=request_body(request).get("current_password"),
    )) is not None:
        return denied

    if invite.status != "pending":
        return Response(
            {"detail": "Invite is not pending."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    invite.token = generate_invite_token()
    invite.expires_at = default_invite_expires_at()
    invite.save(update_fields=["token", "expires_at"])
    audit.log_invite_resent(caller, invite)
    _send_invite_email(invite, request)

    invite = Invite.objects.prefetch_related("workspace_roles__workspace", "invited_by").get(pk=invite.pk)
    return Response(InviteReadSerializer(invite).data)


# --------- continuation exchange (public) ---------

@extend_schema(
    tags=["Team"],
    request=InviteContinuationSerializer,
    responses={
        200: OpenApiResponse(description="Continuation id issued."),
        400: OpenApiResponse(description="Invalid / used / revoked / expired token"),
        429: OpenApiResponse(description="Rate limited"),
    },
)
@api_view(["POST"])
@permission_classes([CsrfEnforced])
@throttle_classes([InviteContinuationThrottle])
def invite_continuation(request):
    """Exchange a raw invite token for a one-shot continuation id.

    Used by the SPA during the existing-account flow: instead of
    embedding the raw token in `?next=/accept-invite?token=...` while
    the user bounces through /login, the SPA exchanges the token here,
    drops the raw token, and carries the opaque continuation id.

    Side benefit: validates the token before the bounce, so a clearly
    invalid link can be reported to the user without round-tripping
    through /login first.
    """
    serializer = InviteContinuationSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    token = serializer.validated_data["token"].strip()

    invite = Invite.objects.filter(token=token).first()
    if invite is None or invite.status != "pending":
        return Response(
            {"detail": "Invalid or already-used invitation."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if invite.is_expired():
        return Response(
            {"detail": "This invitation has expired."},
            status=status.HTTP_410_GONE,
        )

    return Response({"continuation_id": _create_continuation(token)})


# --------- accept-invite (public) ---------

@extend_schema(
    tags=["Team"],
    request=AcceptInviteSerializer,
    responses={
        200: OpenApiResponse(description="Account linked or created. User payload returned."),
        202: OpenApiResponse(description="2FA setup required (tenant.require_2fa=True)."),
        400: OpenApiResponse(description="Invalid token / already used / revoked / weak password"),
        401: OpenApiResponse(description="Existing account — must sign in first."),
        403: OpenApiResponse(description="Authenticated as the wrong user, or account inactive."),
        409: OpenApiResponse(description="Email already in another tenant"),
        410: OpenApiResponse(description="Token expired"),
        429: OpenApiResponse(description="Rate limited"),
    },
)
@api_view(["POST"])
@permission_classes([CsrfEnforced])
@throttle_classes([AcceptInviteThrottle])
def accept_invite(request):
    """Public accept-invite handler.

    Two flows:

    1. **New account.** Email is unknown. Caller must supply a strong
       `password` (validated against AUTH_PASSWORD_VALIDATORS). User is
       created, email auto-verified (the invite delivery IS the
       verification), session opened. If `tenant.require_2fa=True`,
       returns the 2FA setup challenge instead of completing the login.

    2. **Existing account.** Email already has a user. The caller MUST
       be authenticated as that exact user — otherwise we return 401
       (`requires_login`) so the SPA can redirect them to /login. This
       prevents a leaked invite link from auto-logging-in someone else
       under that account. Inactive accounts are also rejected.

    The whole flow is wrapped in `transaction.atomic()` with
    `select_for_update()` on the invite row, so two parallel POSTs
    against the same token serialize and only one succeeds.
    """
    from api.views_2fa import _user_must_setup_2fa, generate_setup_token  # local: avoid circular
    from api.views_auth import _user_payload

    # Accepting an invite logs the user in or issues a 2FA setup token —
    # a bearer credential usable from any client. From an impersonated
    # session that would turn a support hijack into a permanent login (and
    # let the impersonator enroll their own TOTP). Refuse outright.
    if is_hijacked(request):
        return hijacked_forbidden_response()

    serializer = AcceptInviteSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    payload = serializer.validated_data

    # Caller may pass either the raw token (initial click) or a
    # continuation id (after bouncing through /login). The
    # continuation is single-use — consumed atomically here.
    if payload.get("continuation"):
        token = _consume_continuation(payload["continuation"])
        if not token:
            return Response(
                {"detail": "Invalid or already-used invitation."},
                status=status.HTTP_400_BAD_REQUEST,
            )
    else:
        token = payload["token"]

    with transaction.atomic():
        invite = (
            Invite.objects.select_for_update()
            .filter(token=token)
            .first()
        )
        if invite is None or invite.status != "pending":
            return Response(
                {"detail": "Invalid or already-used invitation."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if invite.is_expired():
            invite.status = "expired"
            invite.save(update_fields=["status"])
            return Response(
                {"detail": "This invitation has expired."},
                status=status.HTTP_410_GONE,
            )

        # Refuse invites issued against a tenant that has since been
        # suspended. Without this, the new active_workspace anchor
        # would happily land the user inside an inactive tenant, and
        # the SPA would render the dashboard until the next request
        # got rejected by some downstream gate. `code: tenant_inactive`
        # lets the SPA distinguish this 410 from "invite expired".
        if not invite.tenant.active:
            return Response(
                {"detail": "This tenant is no longer active. Contact support.", "code": "tenant_inactive"},
                status=status.HTTP_410_GONE,
            )

        existing = User.objects.filter(email__iexact=invite.email).first()
        if existing is not None:
            # Existing account — caller MUST be authenticated as this user.
            if not request.user.is_authenticated:
                return Response(
                    {
                        "detail": "Sign in to accept this invitation.",
                        "requires_login": True,
                        "email": invite.email,
                    },
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            if request.user.pk != existing.pk:
                return Response(
                    {
                        "detail": "This invitation is for a different account. Sign out and log in as the invited user.",
                        "wrong_user": True,
                        "email": invite.email,
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            if not existing.is_active:
                return Response(
                    {"detail": "This account is inactive. Contact support."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            # Lock User FIRST (same order as `member_patch`) to avoid an
            # ABBA deadlock against a concurrent role demotion that
            # targets the same (user, tenant). member_patch acquires
            # User → TenantMembership; without this we'd be acquiring
            # TenantMembership → User and Postgres would abort one
            # transaction with `40P01`.
            user = (
                User.objects.select_for_update(of=("self",))
                .filter(pk=existing.pk)
                .first()
            ) or existing
            # Create or update the user's TenantMembership for this tenant.
            # Multi-tenant is allowed: the same user can hold memberships in
            # several tenants at once.
            # Never-demote semantics: if the user is already an owner of this
            # tenant, a non-owner re-acceptance must NOT clear that flag —
            # demotion goes through `member_patch`, which has its own
            # last-owner guard. The duplicate-invite check in
            # invites_list_create blocks the typical race, but this keeps
            # the property locally enforced.
            #
            # The select_for_update on the existing membership (when one
            # exists) closes the narrow race against a concurrent
            # member_patch demotion: without the lock, accept could read
            # `is_owner=True` here, member_patch could commit a demotion,
            # then accept's update_or_create would overwrite the demoted
            # value. With `select_for_update(of=("self",))` + `order_by()`
            # the two paths serialize. order_by() is required because
            # TenantMembership.Meta no longer carries a default ordering
            # but the queryset would otherwise pick up FK joins.
            existing_tm = (
                TenantMembership.objects.select_for_update(of=("self",))
                .filter(user=user, tenant_id=invite.tenant_id)
                .order_by()
                .first()
            )
            new_is_owner = bool(invite.is_tenant_owner) or bool(
                existing_tm and existing_tm.is_owner
            )
            TenantMembership.objects.update_or_create(
                user=user, tenant_id=invite.tenant_id,
                defaults={"is_owner": new_is_owner},
            )
        else:
            # New account.
            password = (payload.get("password") or "").strip()
            if not password:
                return Response(
                    {"password": "Password is required to create a new account."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            # Validate password strength against project policy.
            first_name = (payload.get("first_name") or "").strip()
            last_name = (payload.get("last_name") or "").strip()
            transient = User(
                email=invite.email,
                first_name=first_name,
                last_name=last_name,
            )
            try:
                validate_password(password, user=transient)
            except DjangoValidationError as exc:
                return Response(
                    {"password": " ".join(exc.messages)},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            except Exception:  # noqa: BLE001 — defensive: a misconfigured
                # validator raising something other than ValidationError
                # would otherwise bubble as a 500 inside the atomic block.
                logger.warning(
                    "Password validator raised non-ValidationError for invite %s",
                    invite.pk, exc_info=True,
                )
                return Response(
                    {"password": "Password could not be validated. Please try a different one."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            # Defer User creation when the tenant requires 2FA. The
            # account preemption attack: an attacker who steals the
            # invite token would otherwise create the User (with their
            # chosen password), consume the invite, and lock the legit
            # invitee out — even before completing TOTP setup. Stashing
            # the pending payload in cache and creating the User only
            # after `confirm` closes that window: if the attacker walks
            # away mid-flow, the cache entry expires, the invite stays
            # `pending`, and the real invitee can re-redeem.
            if invite.tenant.require_2fa:
                pending_token = _stash_pending_invite(
                    invite=invite, password=password,
                    first_name=first_name, last_name=last_name,
                )
                return Response(
                    {
                        "requires_2fa_setup": True,
                        "pending_invite": True,
                        "setup_token": pending_token,
                    },
                    status=status.HTTP_202_ACCEPTED,
                )

            try:
                user = User.objects.create_user(
                    email=invite.email,
                    password=password,
                    first_name=first_name,
                    last_name=last_name,
                )
            except IntegrityError:
                # Tight race: another request created a user with this
                # email between our existence check and create. Reload
                # and treat as existing-user — but the caller is anon
                # here (existing branch demands auth), so refuse gently.
                logger.warning(
                    "IntegrityError creating user from invite %s; race or duplicate signup.",
                    invite.pk,
                )
                return Response(
                    {"detail": "An account with this email was just created. Please sign in to accept the invite.", "code": "email_in_use"},
                    status=status.HTTP_409_CONFLICT,
                )
            TenantMembership.objects.create(
                user=user, tenant_id=invite.tenant_id,
                is_owner=bool(invite.is_tenant_owner),
            )

        # Mark email as verified — invite delivery IS the verification.
        EmailAddress.objects.update_or_create(
            user=user, email=invite.email,
            defaults={"verified": True, "primary": True},
        )
        # Drop other accounts' pending (unverified) claims on this address.
        release_pending_claims(invite.email, owner=user)

        # Apply per-workspace memberships, idempotently. Order is
        # deterministic so the active_workspace anchor below picks the
        # same workspace across re-acceptances and across replicas —
        # InviteWorkspaceRole has no default Meta.ordering and an
        # unordered iteration leaked a non-deterministic landing spot.
        # We separate "memberships created" from "candidates for the
        # active-workspace anchor": the membership is created even for
        # inactive / soft-deleted workspaces (the invite predates the
        # deactivation; the membership is the historical truth), but
        # the anchor only considers active, non-deleted workspaces so
        # the user doesn't land inside one they can't reach.
        accepted_workspaces = []
        active_anchor_candidates = []
        for wr in invite.workspace_roles.select_related("workspace").order_by("workspace__created_at"):
            WorkspaceMembership.objects.update_or_create(
                user=user, workspace=wr.workspace,
                defaults={"role": wr.role},
            )
            accepted_workspaces.append(wr.workspace)
            if wr.workspace.active and wr.workspace.deleted_at is None:
                active_anchor_candidates.append(wr.workspace)
        invite.status = "accepted"
        invite.accepted_at = timezone.now()
        invite.save(update_fields=["status", "accepted_at"])
        audit.log_invite_accepted(invite, user)

        # Anchor the user inside the just-joined tenant so `/me` and the SPA
        # land them there. Without this, an existing user accepting an
        # invite to a *second* tenant stays anchored to their old
        # active_workspace (and hence old tenant), and the new
        # TenantMembership only becomes reachable after a manual switcher
        # click. Skip when the user already has an active workspace inside
        # this tenant (re-accept / same-tenant re-invite).
        #
        # `select_for_update(of=("self",))` on the User row serializes
        # this write against any concurrent /workspaces/<id>/activate/
        # call from another tab — without the lock we'd have a benign
        # last-writer-wins race that left the UI session out of sync
        # with the just-accepted tenant.
        if active_anchor_candidates:
            locked_user = (
                User.objects.select_for_update(of=("self",))
                .filter(pk=user.pk)
                .only("id", "active_workspace_id")
                .first()
            )
            if locked_user is not None:
                current_workspace_id = locked_user.active_workspace_id
                current_tenant_id = None
                if current_workspace_id is not None:
                    current_tenant_id = (
                        Workspace.objects.filter(pk=current_workspace_id)
                        .values_list("tenant_id", flat=True).first()
                    )
                if current_workspace_id is None or current_tenant_id != invite.tenant_id:
                    target = active_anchor_candidates[0]
                    User.objects.filter(pk=user.pk).update(active_workspace=target)
                    user.active_workspace = target

    # If tenant requires 2FA and this user hasn't enrolled, return the
    # forced-setup challenge instead of completing the login.
    if _user_must_setup_2fa(user):
        return Response(
            {
                "requires_2fa_setup": True,
                "setup_token": generate_setup_token(user),
            },
            status=status.HTTP_202_ACCEPTED,
        )

    user.backend = "allauth.account.auth_backends.AuthenticationBackend"
    login(request, user)
    return Response({"user": _user_payload(user, request=request)})


# --------- pending-invite: 2FA setup + confirm (public) ---------

@extend_schema(
    tags=["Team"],
    request=drf_serializers.Serializer,
    responses={
        200: OpenApiResponse(description="otpauth_uri returned"),
        400: OpenApiResponse(description="Invalid / expired setup_token"),
        429: OpenApiResponse(description="Rate limited"),
    },
)
@api_view(["POST"])
@permission_classes([CsrfEnforced])
@throttle_classes([PendingInviteSetupThrottle])
def pending_invite_2fa_setup(request):
    """Step 1 of the deferred-creation 2FA flow. Generates a fresh TOTP
    secret, stores it in the cache slot tied to the setup_token, and
    returns the otpauth URI for the SPA to render as a QR. The User
    still doesn't exist at this point."""
    setup_token = (request_body(request).get("setup_token") or "").strip()
    data = _read_pending_invite(setup_token)
    if data is None:
        return Response(
            {"detail": "Invalid or expired setup token.", "code": "token_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    secret_hex = _make_otp_secret_hex()
    data = {**data, "totp_secret": secret_hex}
    _write_pending_invite(setup_token, data)
    return Response({"otpauth_uri": _otpauth_uri(secret_hex, label=data["email"])})


@extend_schema(
    tags=["Team"],
    request=drf_serializers.Serializer,
    responses={
        200: OpenApiResponse(description="User created, 2FA enabled, session opened. Returns recovery codes + user payload."),
        400: OpenApiResponse(description="Invalid token / no setup yet / wrong code / invite no longer valid"),
        409: OpenApiResponse(description="Email is now in use (race with another signup)"),
        410: OpenApiResponse(description="Tenant was suspended during the 2FA enrollment window. Body includes `code: tenant_inactive`."),
        429: OpenApiResponse(description="Rate limited"),
    },
)
@api_view(["POST"])
@permission_classes([CsrfEnforced])
@throttle_classes([PendingInviteConfirmThrottle])
def pending_invite_2fa_confirm(request):
    """Step 2: verify the TOTP code, then atomically create the User +
    confirmed TOTPDevice + recovery codes + memberships, mark the
    invite accepted, and log the user in."""
    from api.views_2fa import _replace_recovery_codes  # local: avoid circular
    from api.views_auth import _user_payload

    setup_token = (request_body(request).get("setup_token") or "").strip()
    code = (request_body(request).get("code") or "").strip()
    data = _read_pending_invite(setup_token)
    if data is None:
        return Response(
            {"detail": "Invalid or expired setup token.", "code": "token_invalid"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not data.get("totp_secret"):
        return Response(
            {"detail": "Call /pending-invite/2fa-setup/ first.", "code": "setup_not_started"},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if not _verify_totp_code(data["totp_secret"], code):
        # Per-setup_token failed-attempts counter. A leaked setup_token
        # plus offline TOTP code guessing would otherwise have ~30 min
        # of throttled-but-still-many tries. After N fails we burn the
        # whole pending-invite slot — the legitimate user re-starts
        # the flow from /accept-invite, the attacker is locked out
        # without affecting other invitees on the same NAT.
        fails = int(data.get("totp_fails", 0)) + 1
        if fails >= PENDING_INVITE_MAX_TOTP_FAILS:
            _delete_pending_invite(setup_token)
            return Response(
                {"detail": "Too many invalid codes. Open the invitation link again to retry.", "code": "setup_burned"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        data = {**data, "totp_fails": fails}
        _write_pending_invite(setup_token, data)
        return Response(
            {"detail": "Invalid code. Try again.", "code": "invalid_otp"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    with transaction.atomic():
        invite = (
            Invite.objects.select_for_update()
            .filter(pk=data["invite_id"])
            .first()
        )
        if invite is None or invite.status != "pending" or invite.is_expired():
            _delete_pending_invite(setup_token)
            return Response(
                {"detail": "Invitation no longer valid.", "code": "token_invalid"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Mirror the `accept_invite` 410 guard: if the tenant was
        # suspended during the 30-min pending-invite TTL window (between
        # initial accept and 2FA confirm), refuse to finalize signup
        # into an inactive tenant. Without this gate the deferred-2FA
        # path could provision User + TenantMembership + WorkspaceMembership
        # in a tenant that no other endpoint will let them touch.
        if not invite.tenant.active:
            _delete_pending_invite(setup_token)
            return Response(
                {"detail": "This tenant is no longer active. Contact support.", "code": "tenant_inactive"},
                status=status.HTTP_410_GONE,
            )
        # Race-final check: nobody else has registered this email since
        # we issued the setup_token.
        if User.objects.filter(email__iexact=invite.email).exists():
            _delete_pending_invite(setup_token)
            return Response(
                {"detail": "An account with this email was just created. Please sign in to accept the invite.", "code": "email_in_use"},
                status=status.HTTP_409_CONFLICT,
            )
        password = _unwrap_password(data.get("password_enc", ""))
        if password is None:
            _delete_pending_invite(setup_token)
            logger.warning(
                "Could not decrypt cached password for pending invite %s — likely SECRET_KEY rotation.",
                invite.pk,
            )
            return Response(
                {"detail": "Invitation no longer valid.", "code": "token_invalid"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            user = User.objects.create_user(
                email=invite.email,
                password=password,
                first_name=data.get("first_name", ""),
                last_name=data.get("last_name", ""),
            )
        except IntegrityError:
            _delete_pending_invite(setup_token)
            logger.warning(
                "IntegrityError creating user from pending invite %s",
                invite.pk,
            )
            return Response(
                {"detail": "An account with this email was just created. Please sign in to accept the invite.", "code": "email_in_use"},
                status=status.HTTP_409_CONFLICT,
            )
        TenantMembership.objects.create(
            user=user, tenant_id=invite.tenant_id,
            is_owner=bool(invite.is_tenant_owner),
        )
        # Confirmed TOTP device with the same secret the user just
        # scanned. `tolerance=1` matches the rest of the codebase.
        TOTPDevice.objects.create(
            user=user, name="default", key=data["totp_secret"],
            confirmed=True, step=30, t0=0, digits=6, tolerance=1,
        )
        codes = _replace_recovery_codes(user)
        StaticDevice.objects.filter(user=user).update(confirmed=True)
        # Email verified — invite delivery IS the verification.
        EmailAddress.objects.update_or_create(
            user=user, email=invite.email,
            defaults={"verified": True, "primary": True},
        )
        # Drop other accounts' pending (unverified) claims on this address.
        release_pending_claims(invite.email, owner=user)
        # Match `accept_invite`: create the membership for every role
        # row (active or not — the invite is the historical truth) but
        # only consider active, non-deleted workspaces for any future
        # anchor logic. `pending_invite_2fa_confirm` doesn't anchor an
        # active_workspace today, but a future revision should consume
        # this list.
        for wr in invite.workspace_roles.select_related("workspace").order_by("workspace__created_at"):
            WorkspaceMembership.objects.update_or_create(
                user=user, workspace=wr.workspace,
                defaults={"role": wr.role},
            )
        invite.status = "accepted"
        invite.accepted_at = timezone.now()
        invite.save(update_fields=["status", "accepted_at"])
        audit.log_invite_accepted(invite, user)

    _delete_pending_invite(setup_token)
    user.backend = "allauth.account.auth_backends.AuthenticationBackend"
    login(request, user)
    return Response({
        "recovery_codes": codes,
        "user": _user_payload(user, request=request),
    })
