from rest_framework import serializers

from tenants.models import WorkspaceMembership

from .models import Invite, InviteWorkspaceRole


class WorkspaceRoleSerializer(serializers.Serializer):
    """`{workspace_id, role}` payload used in invites and member edits."""
    workspace_id = serializers.UUIDField()
    role = serializers.ChoiceField(choices=WorkspaceMembership.ROLE_CHOICES)


class MembershipReadSerializer(serializers.Serializer):
    """Per-workspace membership rendered on the team list."""
    workspace_id = serializers.UUIDField()
    workspace_name = serializers.CharField()
    role = serializers.CharField()


class MemberReadSerializer(serializers.Serializer):
    """A team member as seen on the /team list."""
    id = serializers.UUIDField()
    public_id = serializers.CharField()
    email = serializers.EmailField()
    first_name = serializers.CharField(allow_blank=True)
    last_name = serializers.CharField(allow_blank=True)
    is_tenant_owner = serializers.BooleanField()
    is_active = serializers.BooleanField()
    last_login = serializers.DateTimeField(allow_null=True)
    memberships = MembershipReadSerializer(many=True)


class InviteWorkspaceRoleReadSerializer(serializers.ModelSerializer):
    workspace_name = serializers.CharField(source="workspace.name", read_only=True)

    class Meta:
        model = InviteWorkspaceRole
        fields = ("workspace_id", "workspace_name", "role")


class InviteReadSerializer(serializers.ModelSerializer):
    invited_by_email = serializers.CharField(
        source="invited_by.email", read_only=True, default=None,
    )
    workspace_roles = InviteWorkspaceRoleReadSerializer(many=True, read_only=True)

    class Meta:
        model = Invite
        fields = (
            "id", "email", "is_tenant_owner", "invited_by_email",
            "workspace_roles", "expires_at", "status", "created_at",
        )
        read_only_fields = fields


class InviteCreateSerializer(serializers.Serializer):
    """Request payload for POST /api/team/invites/."""
    email = serializers.EmailField()
    is_tenant_owner = serializers.BooleanField(required=False, default=False)
    memberships = WorkspaceRoleSerializer(many=True, required=False, default=list)


class MemberPatchSerializer(serializers.Serializer):
    """Request payload for PATCH /api/team/members/<id>/."""
    is_tenant_owner = serializers.BooleanField(required=False)
    memberships = WorkspaceRoleSerializer(many=True, required=False)


class AcceptInviteSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=128)
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    password = serializers.CharField(required=False, allow_blank=True, max_length=128)
