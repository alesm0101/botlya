import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from core.mixins import TimeStampedMixin
from tenants.models import Tenant, Workspace, WorkspaceMembership


INVITE_TOKEN_BYTES = 32
INVITE_TTL_DAYS = 7


def generate_invite_token() -> str:
    """`secrets.token_urlsafe(32)` produces ~43 url-safe chars; store up to 64."""
    return secrets.token_urlsafe(INVITE_TOKEN_BYTES)


def default_invite_expires_at():
    return timezone.now() + timedelta(days=INVITE_TTL_DAYS)


class Invite(TimeStampedMixin):
    """Pending invitation to join a tenant. The accept-invite flow uses
    `token` to bind a sign-up to the tenant + memberships specified here.

    Per-workspace memberships are stored in `InviteWorkspaceRole` so an
    invite can grant access to multiple workspaces with different roles.
    """

    INVITE_STATUSES = [
        ("pending", "Pending"),
        ("accepted", "Accepted"),
        ("revoked", "Revoked"),
        ("expired", "Expired"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.ForeignKey(
        Tenant, on_delete=models.CASCADE, related_name="invites",
    )
    email = models.EmailField()
    is_tenant_owner = models.BooleanField(
        default=False,
        help_text=(
            "When True, the invitee is granted `is_tenant_owner=True` on accept. "
            "Only settable by an existing tenant owner or Django staff."
        ),
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True, blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    token = models.CharField(
        max_length=64,
        unique=True,
        db_index=True,
        default=generate_invite_token,
    )
    expires_at = models.DateTimeField(default=default_invite_expires_at)
    status = models.CharField(
        max_length=10, choices=INVITE_STATUSES, default="pending", db_index=True,
    )
    accepted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["tenant", "email"],
                condition=Q(status="pending"),
                name="unique_pending_invite_per_tenant_email",
            ),
        ]

    def __str__(self):
        return f"Invite({self.email} -> {self.tenant.name}, {self.status})"

    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at


class InviteWorkspaceRole(models.Model):
    """Per-workspace role attached to a pending invite. On accept, each row
    becomes a `WorkspaceMembership(user, workspace, role)`."""

    invite = models.ForeignKey(
        Invite, on_delete=models.CASCADE, related_name="workspace_roles",
    )
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE)
    role = models.CharField(
        max_length=10, choices=WorkspaceMembership.ROLE_CHOICES,
    )

    class Meta:
        unique_together = ("invite", "workspace")

    def __str__(self):
        return f"{self.invite.email} -> {self.workspace.name} ({self.role})"
