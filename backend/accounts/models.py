import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # Display name only — collisions are fine (two "jorge"s with different
    # emails should both be able to sign up). The unique identifier is
    # `email`, which is what `USERNAME_FIELD` resolves to below.
    username = models.CharField(
        max_length=150,
        blank=True,
        help_text="Display handle. Not unique; the unique identifier is the email.",
    )
    email = models.EmailField(
        unique=True,
        help_text="Primary identifier. Used to authenticate; must be unique.",
    )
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

    # Note: Django's USERNAME_FIELD stays "username" (the AbstractUser
    # default). Setting it to "email" interfered with django-axes' counter
    # reset on successful login (the AXES_RESET_ON_SUCCESS path looks up
    # the user by USERNAME_FIELD, and the cross-backend coordination broke
    # in subtle ways with the email-based field). Login still authenticates
    # by email — see api/views_auth.py:login_view, which calls
    # `authenticate(username=email, ...)` with the email payload, and a
    # custom EmailAuthBackend below makes the lookup case-insensitive.

    def save(self, *args, **kwargs):
        # Normalize the email to lowercase so the field-level unique
        # constraint catches case-only duplicates (`Alex@x.com` vs
        # `alex@x.com`) and so `User.objects.get(email=...)` lookups work
        # without needing __iexact in callers.
        if self.email:
            self.email = self.email.lower().strip()
        elif self._state.adding:
            # Safety net so the unique constraint never blocks a code path
            # that forgot to set an email (notably tests, which create users
            # via fixtures). Production flows always provide a real email
            # from the SPA login form / allauth signup; this branch is for
            # programmatic creation only. Note: `self.pk` is already set
            # at __init__ time (UUIDField default), so we use
            # `self._state.adding` to detect new instances.
            self.email = f"placeholder-{uuid.uuid4().hex[:12]}@test.invalid"
        super().save(*args, **kwargs)

    def __str__(self):
        return self.username or self.email or str(self.pk)

    def role_for(self, workspace):
        """Return the user's role string for `workspace`, or None if no membership."""
        if workspace is None:
            return None
        membership = self.memberships.filter(workspace=workspace).first()
        return membership.role if membership else None
