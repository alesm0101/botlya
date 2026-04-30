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


class Tenant(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, unique=True, blank=True)
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)


class TenantProfile(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant = models.OneToOneField(
        Tenant, on_delete=models.CASCADE, related_name="profile"
    )
    tax_id = models.CharField(max_length=50, blank=True)
    fiscal_address = models.TextField(blank=True)
    logo = models.ImageField(upload_to="tenants/logos/", blank=True)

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
