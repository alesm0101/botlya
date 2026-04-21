import uuid

from django.db import models
from django.db.models import Q, UniqueConstraint
from django.utils.text import slugify

from core.mixins import (
    AllObjectsManager,
    SoftDeleteManager,
    SoftDeleteMixin,
    TimeStampedMixin,
    WorkspaceMixin,
)

STATUS_CHOICES = [
    ("draft", "Draft"),
    ("active", "Active"),
    ("archived", "Archived"),
]

PAGE_TYPE_CHOICES = [
    ("page", "Page"),
    ("service", "Service"),
]


class Page(WorkspaceMixin, TimeStampedMixin, SoftDeleteMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    type = models.CharField(max_length=20, choices=PAGE_TYPE_CHOICES, default="page")
    linked_service = models.ForeignKey(
        "services.Service",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="linked_pages",
    )
    title = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, blank=True)
    subtitle = models.CharField(max_length=255, blank=True)
    description = models.TextField(blank=True)
    short_description = models.CharField(max_length=300, blank=True)
    parent = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="children"
    )
    order = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft")
    locale = models.CharField(max_length=10, default="es")
    translation_group = models.UUIDField(default=uuid.uuid4)
    meta_title = models.CharField(max_length=255, blank=True)
    meta_description = models.TextField(blank=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["order", "title"]
        unique_together = [
            ["workspace", "parent", "slug", "locale"],
            ["workspace", "locale", "translation_group"],
        ]
        constraints = [
            UniqueConstraint(
                fields=["linked_service", "locale"],
                condition=Q(linked_service__isnull=False),
                name="unique_landing_per_service_locale",
            ),
        ]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.title)
        super().save(*args, **kwargs)


class PageBlock(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    BLOCK_TYPE_CHOICES = [
        ("text", "Text"),
        ("image", "Image"),
        ("hero", "Hero"),
        ("gallery", "Gallery"),
        ("highlights", "Highlights"),
        ("faq", "FAQ"),
        ("testimonials", "Testimonials"),
        ("cta", "CTA"),
        ("booking", "Booking"),
        ("service_list", "Service list"),
        ("service_detail", "Service detail"),
    ]

    page = models.ForeignKey(
        Page, on_delete=models.CASCADE, related_name="blocks"
    )
    block_type = models.CharField(max_length=20, choices=BLOCK_TYPE_CHOICES)
    content = models.JSONField(default=dict, blank=True)
    image = models.ImageField(upload_to="pages/blocks/", blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order"]

    def __str__(self):
        return f"{self.page.title} - {self.get_block_type_display()} ({self.order})"
