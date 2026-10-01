import secrets
import uuid

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models
from django.db.models.functions import Lower


# Public-facing identifier alphabet — confusable-free uppercase + digits.
# `I`, `O`, `1`, `0` are excluded so users transcribing the customer number
# from screen / phone / handwritten note don't get tripped up.
PUBLIC_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
PUBLIC_ID_PREFIX = "BTL-"
PUBLIC_ID_SUFFIX_LEN = 6
PUBLIC_ID_MAX_RETRIES = 10


def generate_public_id():
    """Build a fresh `BTL-XXXXXX` candidate. Caller must check uniqueness."""
    suffix = "".join(secrets.choice(PUBLIC_ID_ALPHABET) for _ in range(PUBLIC_ID_SUFFIX_LEN))
    return f"{PUBLIC_ID_PREFIX}{suffix}"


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
        if email:
            from .emails import normalize_email

            email = normalize_email(email)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email=None, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        from django.core.exceptions import ValidationError

        from .emails import email_in_use, normalize_email, sync_primary_email_address

        if email:
            # Same rules as the admin forms. A ValidationError (not
            # ValueError) is what `createsuperuser` turns into a clean
            # CommandError instead of a traceback. The duplicate check also
            # covers another user's verified allauth EmailAddress, which
            # would otherwise fail allauth's unique-verified-email constraint
            # (IntegrityError) in the sync below.
            email = normalize_email(email)
            if email_in_use(email):
                raise ValidationError(f"The email {email!r} is already in use.")
        from django.db import transaction

        # One unit: a failing EmailAddress sync must not leave a superuser
        # without its verified address behind.
        with transaction.atomic():
            user = self._create_user(email, password, **extra_fields)
            if email:
                # `createsuperuser` bypasses the admin form, so give the
                # account the same verified primary allauth `EmailAddress`
                # (otherwise allauth wipes the password on the first Google
                # login).
                sync_primary_email_address(user)
        return user

    def _create_user(self, email, password, **extra_fields):
        # `User` no longer carries `tenant` / `is_tenant_owner` /
        # `branch` columns (see ticket 86c9qg28d). Production flows
        # build the matching `TenantMembership` row explicitly with
        # their own audit context (accept_invite, deferred-2FA accept,
        # team.member_patch). Tests use the
        # `core.tests.factories.create_user_with_tenant` helper, which
        # composes a User + TenantMembership without any side-channel
        # kwargs on this manager. Passing legacy `tenant=`,
        # `is_tenant_owner=`, or `branch=` here now fails fast (raised
        # by AbstractUser via the model __init__ when the unknown
        # field is forwarded), which is intentional — the shim was a
        # transitional smell and lives on the dedicated factory.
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
    public_id = models.CharField(
        max_length=12,
        unique=True,
        editable=False,
        blank=True,
        # Note: `unique=True` already creates a b-tree index for exact-match
        # lookups, so we don't add `db_index=True` (it would also create a
        # `varchar_pattern_ops` index for LIKE queries we never run).
        help_text=(
            "Stable, public-facing customer identifier (e.g. BTL-A4F7B2). "
            "Auto-generated at create-time, never changes. Safe to expose to "
            "the user, support, and external integrations — opposite to `id` "
            "which is the internal FK and stays internal. API immutability "
            "is enforced at the boundary (PATCH /me/ only accepts ME_EDITABLE_FIELDS), "
            "not at the model level."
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
            "they see when they log in). Tenant membership and ownership live in "
            "TenantMembership; workspace role in WorkspaceMembership."
        ),
    )
    ui_locale = models.CharField(max_length=10, blank=True)
    THEME_CHOICES = [
        ("system", "System"),
        ("light", "Light"),
        ("dark", "Dark"),
    ]
    theme = models.CharField(
        max_length=10,
        choices=THEME_CHOICES,
        default="light",
        help_text="UI color scheme preference. Default is `light`; users opt into `dark` or `system` from /settings. Backend is the source of truth on login; localStorage mirrors it.",
    )

    objects = UserManager()

    class Meta(AbstractUser.Meta):
        constraints = [
            # `unique=True` on `email` is case-sensitive in Postgres; `save()`
            # lowercases, but writes that bypass it (`QuerySet.update`, raw
            # SQL) or race the admin's pre-save check could still create two
            # accounts whose emails differ only in case.
            models.UniqueConstraint(Lower("email"), name="accounts_user_email_ci_unique"),
        ]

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
        # Generate public_id once at create-time. Loop with a hard cap so a
        # misconfigured alphabet/length fails fast instead of hanging.
        if self._state.adding and not self.public_id:
            for _ in range(PUBLIC_ID_MAX_RETRIES):
                candidate = generate_public_id()
                if not type(self).objects.filter(public_id=candidate).exists():
                    self.public_id = candidate
                    break
            else:
                raise RuntimeError(
                    "Could not generate a unique public_id after "
                    f"{PUBLIC_ID_MAX_RETRIES} attempts; check PUBLIC_ID_ALPHABET "
                    "and PUBLIC_ID_SUFFIX_LEN."
                )
        super().save(*args, **kwargs)

    def __str__(self):
        return self.username or self.email or str(self.pk)

    def role_for(self, workspace):
        """Return the user's role string for `workspace`, or None if no membership."""
        if workspace is None:
            return None
        membership = self.memberships.filter(workspace=workspace).first()
        return membership.role if membership else None

    def default_workspace(self):
        """First active workspace this user can reach, or None: via an
        explicit `WorkspaceMembership`, else any workspace of a tenant they
        own (owners reach every workspace of their tenant without a
        membership). Oldest first, so the choice is stable."""
        from tenants.models import Workspace

        membership = (
            # Same filters as the owner branch below: `self.memberships` does
            # not go through Workspace's soft-delete manager.
            self.memberships.filter(
                workspace__active=True,
                workspace__deleted_at__isnull=True,
                workspace__tenant__active=True,
            )
            .select_related("workspace")
            .order_by("workspace__created_at")
            .first()
        )
        if membership is not None:
            return membership.workspace
        return (
            Workspace.objects.filter(
                active=True,
                tenant__active=True,
                tenant__tenant_memberships__user=self,
                tenant__tenant_memberships__is_owner=True,
            )
            .order_by("created_at")
            .first()
        )

    def is_owner_of(self, tenant):
        """Return True if the user holds a `TenantMembership(is_owner=True)`
        for `tenant`. Reads from the membership table — there is no longer
        a global `is_tenant_owner` flag on the User row."""
        if tenant is None:
            return False
        tenant_id = getattr(tenant, "pk", tenant)
        return self.tenant_memberships.filter(tenant_id=tenant_id, is_owner=True).exists()

    def tenants_qs(self):
        """Return a queryset of `Tenant` rows this user has a membership in."""
        from tenants.models import Tenant

        return Tenant.objects.filter(tenant_memberships__user=self).distinct()

    # ---------- Legacy read-only shims (post 86c9qg28d) ----------
    # The `tenant`, `tenant_id`, and `is_tenant_owner` columns were
    # moved into `tenants.TenantMembership`. A lot of consumer code
    # (admin filters, tests, billing helpers) still expects them as
    # attributes on the User. These properties resolve via the same
    # `resolved_tenant()` anchor the middleware uses. They are
    # READ-ONLY — writes happen via the membership model directly.

    @property
    def tenant(self):
        return self.resolved_tenant()

    @property
    def tenant_id(self):
        tenant = self.resolved_tenant()
        return tenant.pk if tenant is not None else None

    @property
    def is_tenant_owner(self):
        tenant = self.resolved_tenant()
        return self.is_owner_of(tenant) if tenant is not None else False

    def resolved_tenant_context(self):
        """Resolve `(tenant, tenant_membership)` for this user in one
        pass so the middleware can cache the membership row without a
        follow-up query. Returns `(None, None)` when no tenant can be
        resolved.

        Order of resolution:
        1. The tenant of the user's `active_workspace` IF the user
           still holds a `TenantMembership` in that tenant. Defense in
           depth: the `member_delete` flow clears `active_workspace`
           when the membership is dropped, but a stale row (deleted
           via /admin, a migration, or a future code path that forgot
           to clear) would otherwise resolve to a tenant the user no
           longer belongs to.
        2. If the user has exactly one `TenantMembership`, that tenant.
        3. None.
        """
        workspace = self.active_workspace
        if workspace is not None and workspace.tenant_id is not None:
            membership = (
                self.tenant_memberships.select_related("tenant")
                .filter(tenant_id=workspace.tenant_id)
                .first()
            )
            if membership is not None:
                return membership.tenant, membership
        memberships = list(self.tenant_memberships.select_related("tenant")[:2])
        if len(memberships) == 1:
            return memberships[0].tenant, memberships[0]
        return None, None

    def resolved_tenant(self):
        """Backward-compatible wrapper around `resolved_tenant_context`
        that returns just the tenant. Used outside the request hot path
        (e.g. signals, admin, /me payload) where the extra membership
        lookup is not a perf concern."""
        tenant, _ = self.resolved_tenant_context()
        return tenant
