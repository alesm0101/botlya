import os
import secrets
import uuid

from django.db import models
from django.utils.text import slugify

from core.mixins import (
    AllObjectsManager,
    SoftDeleteManager,
    SoftDeleteMixin,
    TenantMixin,
    TimeStampedMixin,
)


def hashed_tenant_logo_upload(_instance, filename):
    """Random UUID filename for TenantProfile.logo — defeats /media URL
    enumeration. Currently no serializer exposes this field but the
    upload_to callable is in place so any future endpoint inherits the
    anti-enumeration behaviour for free."""
    ext = os.path.splitext(filename or "")[1].lower()
    return f"tenants/logos/{uuid.uuid4().hex}{ext}"


# Tenant-facing public identifier — distinct prefix from User.public_id
# (`BTL-`) so a value alone tells you which entity it belongs to.
# Customer-friendly: "tu número de cliente es BTL-T-A4F7B2".
TENANT_PUBLIC_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
TENANT_PUBLIC_ID_PREFIX = "BTL-T-"
TENANT_PUBLIC_ID_SUFFIX_LEN = 6
TENANT_PUBLIC_ID_MAX_RETRIES = 10


def generate_tenant_public_id():
    """Build a fresh BTL-T-XXXXXX candidate. Caller must check uniqueness."""
    suffix = "".join(
        secrets.choice(TENANT_PUBLIC_ID_ALPHABET) for _ in range(TENANT_PUBLIC_ID_SUFFIX_LEN)
    )
    return f"{TENANT_PUBLIC_ID_PREFIX}{suffix}"


class Tenant(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True, blank=True)
    active = models.BooleanField(default=True)
    public_id = models.CharField(
        max_length=14,
        unique=True,
        editable=False,
        blank=True,
        help_text=(
            "Stable, public-facing customer identifier (e.g. BTL-T-A4F7B2). "
            "Auto-generated at create-time, never changes. Shown to the user "
            "in /settings as 'Customer number' and used by support to "
            "identify the billing account. The `BTL-T-` prefix distinguishes "
            "tenant IDs from user IDs (`BTL-`) at a glance."
        ),
    )
    require_2fa = models.BooleanField(
        default=False,
        help_text=(
            "When True, every user in this tenant is forced to enroll a TOTP "
            "device at next login. Tenant owners flip this from /settings; "
            "Django staff can flip it from /admin/tenants/tenant/."
        ),
    )

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        if self._state.adding and not self.public_id:
            for _ in range(TENANT_PUBLIC_ID_MAX_RETRIES):
                candidate = generate_tenant_public_id()
                if not type(self).objects.filter(public_id=candidate).exists():
                    self.public_id = candidate
                    break
            else:
                raise RuntimeError(
                    "Could not generate a unique tenant public_id after "
                    f"{TENANT_PUBLIC_ID_MAX_RETRIES} attempts."
                )
        super().save(*args, **kwargs)


class TenantProfile(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.OneToOneField(
        Tenant, on_delete=models.CASCADE, related_name="profile"
    )
    tax_id = models.CharField(max_length=50, blank=True)
    fiscal_address = models.TextField(blank=True)
    logo = models.ImageField(upload_to=hashed_tenant_logo_upload, blank=True)

    def __str__(self):
        return f"Profile: {self.tenant.name}"


def default_supported_locales():
    return ["es"]


class Workspace(TenantMixin, TimeStampedMixin, SoftDeleteMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, blank=True)
    active = models.BooleanField(default=True)
    default_locale = models.CharField(max_length=10, default="es")
    supported_locales = models.JSONField(default=default_supported_locales, blank=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["name"]
        unique_together = ["tenant", "slug"]

    def __str__(self):
        return f"{self.tenant.name} / {self.name}"

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)


class TenantMembership(TimeStampedMixin):
    """Per-(user, tenant) row carrying tenant-level authority.

    Replaces the historical `User.tenant` FK + `User.is_tenant_owner` boolean
    so that a single user can belong to multiple tenants (one membership per
    tenant). Tenant-level concerns live here: `is_owner` (billing, workspace
    CRUD, tenant settings) and `branch` (the user's affiliated branch /
    department within the tenant).

    Workspace-level role (`admin`/`editor`/`viewer`) stays on the sibling
    `WorkspaceMembership`.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        "accounts.User", on_delete=models.CASCADE, related_name="tenant_memberships"
    )
    tenant = models.ForeignKey(
        Tenant, on_delete=models.CASCADE, related_name="tenant_memberships"
    )
    is_owner = models.BooleanField(
        default=False,
        help_text=(
            "Cross-workspace authority within the tenant: create/delete workspaces, "
            "billing, invite users. Per-workspace content roles live in WorkspaceMembership."
        ),
    )
    branch = models.ForeignKey(
        "tenants.TenantBranch",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="tenant_memberships",
    )

    class Meta:
        unique_together = ("user", "tenant")
        # No default ordering: this model is read on every authenticated
        # request via `TenantMiddleware`, and the previous
        # `["tenant__name", "user__email"]` forced a 2-way JOIN on every
        # `.first()` / `.exists()` even when the caller didn't need
        # ordering. Admin / list views that want a stable order call
        # `.order_by(...)` explicitly.
        indexes = [
            models.Index(
                fields=["tenant", "is_owner"],
                name="tm_tenant_owner_idx",
            ),
        ]

    def __str__(self):
        suffix = " (owner)" if self.is_owner else ""
        return f"{self.user} @ {self.tenant}{suffix}"

    def clean(self):
        """Disallow cross-tenant branches: a TenantMembership's `branch`
        must belong to the same tenant as the membership itself."""
        from django.core.exceptions import ValidationError as _VE

        super().clean()
        if self.branch_id and self.branch.tenant_id != self.tenant_id:
            raise _VE({
                "branch": "Branch must belong to the same tenant as the membership.",
            })


class WorkspaceMembership(TimeStampedMixin):
    ROLE_CHOICES = [
        ("admin", "Admin"),
        ("editor", "Editor"),
        ("viewer", "Viewer"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        "accounts.User", on_delete=models.CASCADE, related_name="memberships"
    )
    workspace = models.ForeignKey(
        Workspace, on_delete=models.CASCADE, related_name="memberships"
    )
    role = models.CharField(max_length=20, choices=ROLE_CHOICES)

    class Meta:
        unique_together = ("user", "workspace")
        ordering = ["workspace__name", "user__username"]

    def __str__(self):
        return f"{self.user} @ {self.workspace} ({self.role})"


class TenantBranch(TenantMixin, TimeStampedMixin):
    BRANCH_TYPE_CHOICES = [
        ("branch", "Branch"),
        ("department", "Department"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    type = models.CharField(max_length=20, choices=BRANCH_TYPE_CHOICES, default="branch")
    address = models.TextField(blank=True)
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    is_main = models.BooleanField(default=False)

    class Meta:
        verbose_name_plural = "tenant branches"
        ordering = ["-is_main", "name"]

    def __str__(self):
        return f"{self.name} ({self.get_type_display()})"
