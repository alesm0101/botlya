import os
import uuid

from django.db import models, transaction
from django.db.models import Q, UniqueConstraint
from django.utils import timezone
from django.utils.text import slugify

from core.mixins import (
    AllObjectsManager,
    SoftDeleteManager,
    SoftDeleteMixin,
    TimeStampedMixin,
    WorkspaceMixin,
)


def hashed_service_hero_upload(_instance, filename):
    """Random UUID filename for Service.hero_image — same rationale as the
    pages and products upload callables."""
    ext = os.path.splitext(filename or "")[1].lower()
    return f"services/{uuid.uuid4().hex}{ext}"

STATUS_CHOICES = [
    ("draft", "Draft"),
    ("active", "Active"),
    ("archived", "Archived"),
]

TRANSLATION_STATUS_CHOICES = [
    ("draft", "Draft"),
    ("published", "Published"),
    ("stale", "Stale"),
]


class ServiceCategory(WorkspaceMixin, TimeStampedMixin):
    """Canonical, locale-agnostic ServiceCategory. Name + slug live in translations."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        verbose_name_plural = "service categories"
        ordering = ["order", "created_at"]

    def __str__(self):
        tr = self.translations.first()
        return tr.name if tr else f"<ServiceCategory {self.pk}>"


class ServiceCategoryTranslation(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        ServiceCategory, on_delete=models.CASCADE, related_name="translations"
    )
    workspace = models.ForeignKey(
        "tenants.Workspace", on_delete=models.CASCADE,
        related_name="service_category_translations",
    )
    locale = models.CharField(max_length=10)
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, blank=True)

    class Meta:
        unique_together = [
            ["category", "locale"],
            ["workspace", "locale", "slug"],
        ]
        ordering = ["locale"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name) or "category"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} [{self.locale}]"


class Service(SoftDeleteMixin, WorkspaceMixin, TimeStampedMixin):
    """Canonical, locale-agnostic Service. Physical fields (price, duration,
    capacity, category, hero_image) are shared across locales. Text + slug
    fields live in ServiceTranslation.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        ServiceCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="services",
    )
    PRICE_TYPE_CHOICES = [
        ("fixed", "Fixed"),
        ("from", "From"),
        ("free", "Free"),
        ("range", "Range"),
    ]

    price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    price_max = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    price_type = models.CharField(max_length=10, choices=PRICE_TYPE_CHOICES, blank=True)
    duration_minutes = models.PositiveIntegerField(null=True, blank=True)
    buffer_minutes = models.PositiveIntegerField(null=True, blank=True)
    capacity = models.PositiveIntegerField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft")
    auto_confirm = models.BooleanField(default=True)
    hero_image = models.ImageField(upload_to=hashed_service_hero_upload, blank=True)
    is_featured = models.BooleanField(default=False)
    order = models.PositiveIntegerField(default=0)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        # Group services by their category's manual order (from
        # ServiceCategory.order), then within each category: featured first,
        # then per-service manual order, then created_at as stable tie-break.
        # Services without a category sort after categorized ones (NULL last
        # in PostgreSQL ASC). Drives both admin list and public catalog
        # rendering.
        ordering = [
            "category__order",
            "category__created_at",
            "-is_featured",
            "order",
            "created_at",
        ]

    def __str__(self):
        tr = self.translations.first()
        return tr.name if tr else f"<Service {self.pk}>"

    def soft_delete(self):
        """Cascade soft-delete to LIVE translations atomically. Individually
        trashed translations keep their own `deleted_at` (cascade grouping)."""
        now = timezone.now()
        with transaction.atomic():
            self.deleted_at = now
            self.save(update_fields=["deleted_at"])
            ServiceTranslation.all_objects.filter(
                service=self, deleted_at__isnull=True,
            ).update(deleted_at=now)

    def restore(self):
        """Timestamp-matched cascade restore — restoring every trashed row
        would resurrect individually deleted translations and can flip two
        rows of the same (service, locale) live at once (IntegrityError
        against the live-only unique constraints)."""
        cascade_ts = self.deleted_at
        with transaction.atomic():
            self.deleted_at = None
            self.save(update_fields=["deleted_at"])
            ServiceTranslation.all_objects.filter(
                service=self, deleted_at=cascade_ts,
            ).update(deleted_at=None)


class ServiceTranslation(SoftDeleteMixin, TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    service = models.ForeignKey(
        Service, on_delete=models.CASCADE, related_name="translations"
    )
    workspace = models.ForeignKey(
        "tenants.Workspace", on_delete=models.CASCADE,
        related_name="service_translations",
    )
    locale = models.CharField(max_length=10)
    slug = models.SlugField(max_length=255, blank=True)
    name = models.CharField(max_length=255)
    subtitle = models.CharField(max_length=255, blank=True)
    description = models.TextField(blank=True)
    short_description = models.CharField(max_length=300, blank=True)
    translation_status = models.CharField(
        max_length=20, choices=TRANSLATION_STATUS_CHOICES, default="published"
    )

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        # Conditional (live rows only) so a soft-deleted row never blocks
        # recreating the same locale/slug — the slug is released on delete.
        constraints = [
            UniqueConstraint(
                fields=["service", "locale"],
                condition=Q(deleted_at__isnull=True),
                name="uniq_service_translation_service_locale_live",
            ),
            UniqueConstraint(
                fields=["workspace", "locale", "slug"],
                condition=Q(deleted_at__isnull=True),
                name="uniq_service_translation_ws_locale_slug_live",
            ),
        ]
        ordering = ["locale"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name) or "service"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} [{self.locale}]"
