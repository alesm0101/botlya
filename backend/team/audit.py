"""AuditLog helpers for team mutations.

We reuse the existing `core.AuditLog` model with the existing actions
(create / update / delete). The `model_name` field differentiates
('Invite', 'User', 'WorkspaceMembership').
"""

from core.models import AuditLog


def log_invite_created(user, invite):
    AuditLog.objects.create(
        user=user, workspace=None,
        action="create", model_name="Invite",
        object_id=str(invite.pk), object_repr=invite.email,
        metadata={
            "tenant_id": str(invite.tenant_id),
            "is_tenant_owner": invite.is_tenant_owner,
            "workspace_count": invite.workspace_roles.count(),
        },
    )


def log_invite_resent(user, invite):
    AuditLog.objects.create(
        user=user, workspace=None,
        action="update", model_name="Invite",
        object_id=str(invite.pk), object_repr=invite.email,
        metadata={"token_rotated": True},
    )


def log_invite_revoked(user, invite):
    AuditLog.objects.create(
        user=user, workspace=None,
        action="delete", model_name="Invite",
        object_id=str(invite.pk), object_repr=invite.email,
        metadata={"reason": "revoked"},
    )


def log_invite_accepted(invite, accepted_by):
    AuditLog.objects.create(
        user=accepted_by, workspace=None,
        action="update", model_name="Invite",
        object_id=str(invite.pk), object_repr=invite.email,
        metadata={"accepted_user_id": str(accepted_by.pk)},
    )


def log_member_role_changed(user, target, changed_fields):
    AuditLog.objects.create(
        user=user, workspace=None,
        action="update", model_name="User",
        object_id=str(target.pk), object_repr=target.email,
        metadata={"changed_fields": changed_fields},
    )


def log_membership_added(user, target, workspace, role):
    AuditLog.objects.create(
        user=user, workspace=workspace,
        action="create", model_name="WorkspaceMembership",
        object_id=str(target.pk), object_repr=f"{target.email}@{workspace.name}",
        metadata={"role": role},
    )


def log_membership_removed(user, target, workspace, role):
    AuditLog.objects.create(
        user=user, workspace=workspace,
        action="delete", model_name="WorkspaceMembership",
        object_id=str(target.pk), object_repr=f"{target.email}@{workspace.name}",
        metadata={"role": role},
    )


def log_member_removed_from_tenant(user, target, tenant_id):
    AuditLog.objects.create(
        user=user, workspace=None,
        action="delete", model_name="User",
        object_id=str(target.pk), object_repr=target.email,
        metadata={"removed_from_tenant": str(tenant_id)},
    )
