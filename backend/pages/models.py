from django.db import models
from django.utils.text import slugify

from core.mixins import (
    AllObjectsManager,
    SoftDeleteManager,
    SoftDeleteMixin,
    TimeStampedMixin,
    WorkspaceMixin,
)


class Page(WorkspaceMixin, TimeStampedMixin, SoftDeleteMixin):
    title = models.CharField(max_length=255)
    slug = models.SlugField(max_length=255, blank=True)
    subtitle = models.CharField(max_length=255, blank=True)
    parent = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="children"
    )
    order = models.PositiveIntegerField(default=0)
    active = models.BooleanField(default=False)
    meta_title = models.CharField(max_length=255, blank=True)
    meta_description = models.TextField(blank=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["order", "title"]
        unique_together = ["workspace", "parent", "slug"]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.title)
        super().save(*args, **kwargs)


class PageTemplate(WorkspaceMixin, TimeStampedMixin, SoftDeleteMixin):
    """
    A reusable page layout for products or categories. Template blocks use
    variable placeholders like {{product.name}} that are resolved at render time.
    """

    ENTITY_TYPE_CHOICES = [
        ("product", "Product"),
        ("category", "Category"),
    ]

    name = models.CharField(max_length=255)
    entity_type = models.CharField(max_length=20, choices=ENTITY_TYPE_CHOICES)
    active = models.BooleanField(default=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["name"]
        unique_together = ["workspace", "entity_type"]

    def __str__(self):
        return f"{self.name} ({self.get_entity_type_display()})"


TEMPLATE_BLOCK_TYPE_CHOICES = [
    ("text", "Text"),
    ("image", "Image"),
    ("hero", "Hero"),
    ("gallery", "Gallery"),
    ("product_info", "Product Info"),
    ("product_gallery", "Product Gallery"),
    ("product_list", "Product List"),
]


class PageTemplateBlock(TimeStampedMixin):
    template = models.ForeignKey(
        PageTemplate, on_delete=models.CASCADE, related_name="blocks"
    )
    block_type = models.CharField(max_length=20, choices=TEMPLATE_BLOCK_TYPE_CHOICES)
    content = models.JSONField(default=dict, blank=True)
    image = models.ImageField(upload_to="templates/blocks/", blank=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["order"]

    def __str__(self):
        return f"{self.template.name} - {self.get_block_type_display()} ({self.order})"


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
