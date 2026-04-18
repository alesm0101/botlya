import uuid

from django.db import models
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


class Page(WorkspaceMixin, TimeStampedMixin, SoftDeleteMixin):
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

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.title)
        super().save(*args, **kwargs)


class PageBlock(TimeStampedMixin):
    BLOCK_TYPE_CHOICES = [
        ("text", "Text"),
        ("image", "Image"),
        ("hero", "Hero"),
        ("gallery", "Gallery"),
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
