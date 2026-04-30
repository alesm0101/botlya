import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.ForeignKey(
        "tenants.Tenant",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="users",
    )
    is_tenant_owner = models.BooleanField(
        default=False,
        help_text=(
            "Cross-workspace authority within the tenant: create/delete workspaces, "
            "billing, invite users to the tenant. Per-workspace content roles live in "
            "WorkspaceMembership."
        ),
    )
    active_workspace = models.ForeignKey(
        "tenants.Workspace",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="active_users",
        help_text=(
            "Currently active workspace for this user (UI session state — what "
            "they see when they log in). Permissions live in WorkspaceMembership."
        ),
    )
    branch = models.ForeignKey(
        "tenants.TenantBranch",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="users",
    )
    ui_locale = models.CharField(max_length=10, blank=True)

    def __str__(self):
        return self.username

    def role_for(self, workspace):
        """Return the user's role string for `workspace`, or None if no membership."""
        if workspace is None:
            return None
        membership = self.memberships.filter(workspace=workspace).first()
        return membership.role if membership else None
