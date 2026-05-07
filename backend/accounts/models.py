import uuid

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager):
    """Email-first manager that pairs with `USERNAME_FIELD = "email"`.

    Tolerates legacy `create_user(username=..., password=...)` calls (no
    explicit email): `User.save()` injects a placeholder, so test fixtures
    that pre-date the email-as-USERNAME_FIELD switch keep working.
    """

    use_in_migrations = True

    def create_user(self, email=None, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email=None, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        return self._create_user(email, password, **extra_fields)

    def _create_user(self, email, password, **extra_fields):
        normalized = self.normalize_email(email) if email else ""
        user = self.model(email=normalized, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user


class User(AbstractUser):
    # Email is the canonical auth identifier — aligned with the SaaS-default
    # convention. `username` stays as a non-unique display handle (two
    # "jorge"s with different emails are fine). Axes lockout still keys on
    # the literal "username" field name (axes' own naming, unrelated to
    # USERNAME_FIELD) and we pass the email as the value — see
    # api/views_auth.py:login_view.
    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []  # createsuperuser only prompts for email + password.

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    username = models.CharField(
        max_length=150,
        blank=True,
        help_text="Display handle. Intentionally non-unique; the auth identifier is email.",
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

    objects = UserManager()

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
