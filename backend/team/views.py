"""Team management endpoints. See docs/plans/86c9dh1wt.md.

Defense-in-depth: every endpoint enforces permissions independently.
The frontend gates UX, but never the security boundary."""

from datetime import timedelta

from allauth.account.models import EmailAddress
from django.conf import settings as django_settings
from django.contrib.auth import get_user_model, login
from django.core.mail import send_mail
from django.db import transaction
from django.template.loader import render_to_string
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from tenants.models import Tenant, Workspace, WorkspaceMembership

from . import audit
from .models import Invite, InviteWorkspaceRole, default_invite_expires_at, generate_invite_token
from .permissions import (
    admin_workspace_ids,
    can_promote_to_tenant_owner,
    can_view_platform_team,
    can_view_workspace_team,
)
from .serializers import (
    AcceptInviteSerializer,
    InviteCreateSerializer,
    InviteReadSerializer,
    MemberPatchSerializer,
    MemberReadSerializer,
)

User = get_user_model()


# --------- helpers ---------

def _serialize_member(user) -> dict:
    return {
        "id": user.id,
        "public_id": user.public_id,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_tenant_owner": user.is_tenant_owner,
        "is_active": user.is_active,
        "last_login": user.last_login,
        "memberships": [
            {
                "workspace_id": m.workspace_id,
                "workspace_name": m.workspace.name,
                "role": m.role,
            }
            for m in user.memberships.select_related("workspace").all()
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
            User.objects.filter(
                tenant_id=workspace.tenant_id,
                is_tenant_owner=True,
            ).values_list("id", flat=True)
        )
        users = (
            User.objects
            .filter(id__in=member_ids | owner_ids)
            .prefetch_related("memberships__workspace")
            .order_by("email")
        )
    else:
        if not can_view_platform_team(user):
            return Response(status=status.HTTP_403_FORBIDDEN)
        if user.tenant_id is None:
            return Response([])
        users = (
            User.objects
            .filter(tenant_id=user.tenant_id)
            .prefetch_related("memberships__workspace")
            .order_by("email")
        )

    return Response([_serialize_member(u) for u in users])


@extend_schema(
    tags=["Team"],
    request=MemberPatchSerializer,
    responses={200: MemberReadSerializer},
)
@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def member_patch(request, user_id):
    """Edit a member's role / memberships.

    - Setting `is_tenant_owner` requires can_promote_to_tenant_owner.
    - Setting `memberships` only allowed for workspaces inside the
      caller's `admin_workspace_ids`.
    - Memberships in workspaces outside that scope are PRESERVED — the
      caller can't accidentally remove access they can't see.
    """
    caller = request.user
    target = User.objects.filter(pk=user_id).prefetch_related("memberships").first()
    if target is None:
        return Response(status=status.HTTP_404_NOT_FOUND)

    if caller.tenant_id != target.tenant_id and not caller.is_staff:
        return Response(status=status.HTTP_404_NOT_FOUND)

    serializer = MemberPatchSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    payload = serializer.validated_data

    changed: dict = {}

    if "is_tenant_owner" in payload:
        if not can_promote_to_tenant_owner(caller):
            return Response(status=status.HTTP_403_FORBIDDEN)
        new_value = bool(payload["is_tenant_owner"])
        # Last-owner guard: refuse demoting the sole owner.
        if not new_value and target.is_tenant_owner:
            others = User.objects.filter(
                tenant_id=target.tenant_id, is_tenant_owner=True, is_active=True,
            ).exclude(pk=target.pk).exists()
            if not others:
                return Response(
                    {"detail": "Cannot demote the last owner of this tenant."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        if target.is_tenant_owner != new_value:
            changed["is_tenant_owner"] = {"from": target.is_tenant_owner, "to": new_value}
            target.is_tenant_owner = new_value

    if "memberships" in payload:
        scope = admin_workspace_ids(caller)
        # Desired state per workspace: ws_id -> role.
        desired: dict = {m["workspace_id"]: m["role"] for m in payload["memberships"]}

        # Reject any workspace outside caller's admin scope (in `desired`
        # OR in the existing memberships we'd implicitly remove).
        if not set(desired.keys()).issubset(scope):
            return Response(
                {"detail": "You can only edit memberships in workspaces you administer."},
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            if changed:
                target.save(update_fields=["is_tenant_owner"])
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
    elif changed:
        target.save(update_fields=["is_tenant_owner"])

    if changed:
        audit.log_member_role_changed(caller, target, changed)

    target.refresh_from_db()
    return Response(_serialize_member(target))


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

    Without param: full removal — drop all memberships and unset
    user.tenant. Permission: can_view_platform_team. Last-tenant-owner
    guard fires.
    """
    caller = request.user
    target = User.objects.filter(pk=user_id).first()
    if target is None:
        return Response(status=status.HTTP_404_NOT_FOUND)
    if caller.tenant_id != target.tenant_id and not caller.is_staff:
        return Response(status=status.HTTP_404_NOT_FOUND)
    if target.pk == caller.pk:
        return Response(
            {"detail": "Use the delete-account flow to remove yourself."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    workspace = _resolve_workspace_param(request)

    if workspace is not None:
        if workspace.id not in admin_workspace_ids(caller):
            return Response(status=status.HTTP_403_FORBIDDEN)
        with transaction.atomic():
            membership = WorkspaceMembership.objects.filter(
                user=target, workspace=workspace,
            ).first()
            if membership is None:
                return Response(status=status.HTTP_204_NO_CONTENT)
            audit.log_membership_removed(caller, target, workspace, membership.role)
            membership.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    # Tenant-scope removal.
    if not can_view_platform_team(caller):
        return Response(status=status.HTTP_403_FORBIDDEN)

    if target.is_tenant_owner:
        others = User.objects.filter(
            tenant_id=target.tenant_id, is_tenant_owner=True, is_active=True,
        ).exclude(pk=target.pk).exists()
        if not others:
            return Response(
                {"detail": "Cannot remove the last owner of this tenant."},
                status=status.HTTP_400_BAD_REQUEST,
            )

    with transaction.atomic():
        old_tenant_id = target.tenant_id
        # Drop all memberships first (audited).
        for m in WorkspaceMembership.objects.filter(user=target).select_related("workspace"):
            audit.log_membership_removed(caller, target, m.workspace, m.role)
            m.delete()
        target.tenant = None
        target.is_tenant_owner = False
        target.save(update_fields=["tenant", "is_tenant_owner"])
        audit.log_member_removed_from_tenant(caller, target, old_tenant_id)
    return Response(status=status.HTTP_204_NO_CONTENT)


# --------- invites ---------

def _send_invite_email(invite: Invite, request) -> None:
    """Best-effort delivery — failure doesn't break invite creation."""
    try:
        accept_url = f"{django_settings.FRONTEND_URL}/accept-invite?token={invite.token}"
        ctx = {
            "tenant_name": invite.tenant.name,
            "inviter_name": (invite.invited_by.email if invite.invited_by else "An admin"),
            "accept_url": accept_url,
        }
        subject = render_to_string("team/invite_email_subject.txt", ctx).strip()
        body = render_to_string("team/invite_email_message.txt", ctx)
        send_mail(
            subject=subject,
            message=body,
            from_email=django_settings.DEFAULT_FROM_EMAIL,
            recipient_list=[invite.email],
            fail_silently=True,
        )
    except Exception:  # noqa: BLE001
        pass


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
            if not can_view_platform_team(caller):
                return Response(status=status.HTTP_403_FORBIDDEN)
            if caller.tenant_id is None:
                return Response([])
            invites = Invite.objects.filter(
                tenant_id=caller.tenant_id, status="pending",
            ).prefetch_related("workspace_roles__workspace", "invited_by")
        return Response(InviteReadSerializer(invites, many=True).data)

    # POST: create invite.
    if caller.tenant_id is None and not caller.is_staff:
        return Response(status=status.HTTP_403_FORBIDDEN)

    serializer = InviteCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    payload = serializer.validated_data

    email = payload["email"].strip().lower()
    is_owner = bool(payload.get("is_tenant_owner", False))
    memberships = payload.get("memberships", [])

    # Permission checks.
    if is_owner and not can_promote_to_tenant_owner(caller):
        return Response(
            {"is_tenant_owner": "You cannot promote to tenant owner."},
            status=status.HTTP_403_FORBIDDEN,
        )

    if not is_owner and not memberships:
        return Response(
            {"detail": "Specify at least one workspace membership or set is_tenant_owner=true."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    target_tenant_id = caller.tenant_id

    workspace_ids = [m["workspace_id"] for m in memberships]
    workspaces = list(Workspace.objects.filter(pk__in=workspace_ids))
    if len(workspaces) != len(set(workspace_ids)):
        return Response(
            {"memberships": "One or more workspace_ids are invalid."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # All workspaces must belong to the caller's tenant (no cross-tenant).
    if any(w.tenant_id != target_tenant_id for w in workspaces):
        return Response(
            {"memberships": "Workspaces must belong to your tenant."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    # Caller must admin every workspace they invite to.
    scope = admin_workspace_ids(caller)
    if any(w.id not in scope for w in workspaces):
        return Response(
            {"memberships": "You can only invite to workspaces you administer."},
            status=status.HTTP_403_FORBIDDEN,
        )

    # Email already a user?
    if User.objects.filter(email__iexact=email).exists():
        return Response(
            {"email": "An account with this email already exists."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Pending invite already exists?
    if Invite.objects.filter(
        tenant_id=target_tenant_id, email=email, status="pending",
    ).exists():
        return Response(
            {"email": "A pending invite for this email already exists."},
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
    if invite.tenant_id != caller.tenant_id and not caller.is_staff:
        return Response(status=status.HTTP_404_NOT_FOUND)

    # Visibility check: same as list (workspace overlap or platform).
    can_view_platform = can_view_platform_team(caller)
    workspace_ids_in_invite = set(
        invite.workspace_roles.values_list("workspace_id", flat=True),
    )
    overlaps_admin_scope = bool(workspace_ids_in_invite & admin_workspace_ids(caller))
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
    if invite.tenant_id != caller.tenant_id and not caller.is_staff:
        return Response(status=status.HTTP_404_NOT_FOUND)

    can_view_platform = can_view_platform_team(caller)
    workspace_ids_in_invite = set(
        invite.workspace_roles.values_list("workspace_id", flat=True),
    )
    overlaps_admin_scope = bool(workspace_ids_in_invite & admin_workspace_ids(caller))
    if not (can_view_platform or overlaps_admin_scope):
        return Response(status=status.HTTP_403_FORBIDDEN)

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


# --------- accept-invite (public) ---------

@extend_schema(
    tags=["Team"],
    request=AcceptInviteSerializer,
    responses={
        200: OpenApiResponse(description="Account linked or created. Either user payload or 2FA setup challenge."),
        400: OpenApiResponse(description="Invalid token / already used / revoked"),
        409: OpenApiResponse(description="Email already in another tenant"),
        410: OpenApiResponse(description="Token expired"),
    },
)
@api_view(["POST"])
@permission_classes([AllowAny])
def accept_invite(request):
    """Public accept-invite handler.

    Idempotent across (token, email) — if a user with the email already
    exists, link memberships to them instead of creating a duplicate.
    Honors tenant 2FA enforcement: returns `requires_2fa_setup` if the
    invitee's tenant requires 2FA and they haven't enrolled yet."""
    from api.views_2fa import _user_must_setup_2fa, generate_setup_token  # local: avoid circular
    from api.views_auth import _user_payload

    serializer = AcceptInviteSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    payload = serializer.validated_data
    token = payload["token"]

    invite = Invite.objects.filter(token=token).first()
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

    existing = User.objects.filter(email__iexact=invite.email).first()
    if existing is not None:
        # If the user is already in another tenant, refuse — we don't
        # support multi-tenant users in v1.
        if existing.tenant_id is not None and existing.tenant_id != invite.tenant_id:
            return Response(
                {"detail": "This email is registered to another tenant. Use a different email or contact support."},
                status=status.HTTP_409_CONFLICT,
            )
        user = existing
        if user.tenant_id is None:
            user.tenant_id = invite.tenant_id
        if invite.is_tenant_owner:
            user.is_tenant_owner = True
        user.save(update_fields=["tenant", "is_tenant_owner"])
    else:
        # Need first_name / password for new users.
        password = (payload.get("password") or "").strip()
        if not password:
            return Response(
                {"password": "Password is required to create a new account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = User.objects.create_user(
            email=invite.email,
            password=password,
            first_name=(payload.get("first_name") or "").strip(),
            last_name=(payload.get("last_name") or "").strip(),
            tenant_id=invite.tenant_id,
            is_tenant_owner=invite.is_tenant_owner,
        )

    # Mark email as verified — invite delivery IS the verification.
    EmailAddress.objects.update_or_create(
        user=user, email=invite.email,
        defaults={"verified": True, "primary": True},
    )

    # Apply per-workspace memberships, idempotently.
    with transaction.atomic():
        for wr in invite.workspace_roles.select_related("workspace"):
            WorkspaceMembership.objects.update_or_create(
                user=user, workspace=wr.workspace,
                defaults={"role": wr.role},
            )
        invite.status = "accepted"
        invite.accepted_at = timezone.now()
        invite.save(update_fields=["status", "accepted_at"])
        audit.log_invite_accepted(invite, user)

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
