import uuid

from django.db import models
from django.utils.text import slugify

from core.mixins import TimeStampedMixin, WorkspaceMixin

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

    class Meta:
        verbose_name_plural = "service categories"
        ordering = ["created_at"]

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


class Service(WorkspaceMixin, TimeStampedMixin):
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
    hero_image = models.ImageField(upload_to="services/", blank=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        tr = self.translations.first()
        return tr.name if tr else f"<Service {self.pk}>"


class ServiceTranslation(TimeStampedMixin):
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

    class Meta:
        unique_together = [
            ["service", "locale"],
            ["workspace", "locale", "slug"],
        ]
        ordering = ["locale"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name) or "service"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} [{self.locale}]"
