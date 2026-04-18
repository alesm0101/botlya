import uuid

from django.db import models
from django.utils.text import slugify

from core.mixins import TimeStampedMixin, WorkspaceMixin

STATUS_CHOICES = [
    ("draft", "Draft"),
    ("active", "Active"),
    ("archived", "Archived"),
]


class ServiceCategory(WorkspaceMixin, TimeStampedMixin):
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, blank=True)

    class Meta:
        verbose_name_plural = "service categories"
        ordering = ["name"]
        unique_together = ["workspace", "slug"]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)


class Service(WorkspaceMixin, TimeStampedMixin):
    category = models.ForeignKey(
        ServiceCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="services",
    )
    name = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, blank=True)
    subtitle = models.CharField(max_length=255, blank=True)
    description = models.TextField(blank=True)
    short_description = models.CharField(max_length=300, blank=True)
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
    locale = models.CharField(max_length=10, default="es")
    translation_group = models.UUIDField(default=uuid.uuid4)
    auto_confirm = models.BooleanField(default=True)
    hero_image = models.ImageField(upload_to="services/", blank=True)
    meta_title = models.CharField(max_length=255, blank=True)
    meta_description = models.TextField(blank=True)

    class Meta:
        ordering = ["name"]
        unique_together = [
            ["workspace", "slug", "locale"],
            ["workspace", "locale", "translation_group"],
        ]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)


class ServiceBlock(TimeStampedMixin):
    BLOCK_TYPE_CHOICES = [
        ("hero", "Hero"),
        ("text", "Text"),
        ("gallery", "Gallery"),
        ("highlights", "Highlights"),
        ("booking_cta", "Booking CTA"),
        ("faq", "FAQ"),
        ("testimonials", "Testimonials"),
    ]

    service = models.ForeignKey(
        Service, on_delete=models.CASCADE, related_name="blocks"
    )
    block_type = models.CharField(max_length=20, choices=BLOCK_TYPE_CHOICES)
    content = models.JSONField(default=dict, blank=True)
    image = models.ImageField(upload_to="services/blocks/", blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order"]

    def __str__(self):
        return f"{self.service.name} - {self.get_block_type_display()} ({self.order})"
