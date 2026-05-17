import os
import uuid

from django.db import models
from django.utils.text import slugify

from core.mixins import TimeStampedMixin, WorkspaceMixin


def hashed_product_image_upload(_instance, filename):
    """Random UUID filename for ProductImage.image — defeats /media URL
    enumeration even when MEDIA_ROOT is served unauthenticated and prevents
    cross-tenant collisions on identical original filenames."""
    ext = os.path.splitext(filename or "")[1].lower()
    return f"products/images/{uuid.uuid4().hex}{ext}"

STATUS_CHOICES = [
    ("draft", "Draft"),
    ("active", "Active"),
    ("archived", "Archived"),
]


class Category(WorkspaceMixin, TimeStampedMixin):
    """Canonical, locale-agnostic product Category. Name + slug in translations."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        verbose_name_plural = "categories"
        ordering = ["order", "created_at"]

    def __str__(self):
        tr = self.translations.first()
        return tr.name if tr else f"<Category {self.pk}>"


class CategoryTranslation(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        Category, on_delete=models.CASCADE, related_name="translations"
    )
    workspace = models.ForeignKey(
        "tenants.Workspace", on_delete=models.CASCADE,
        related_name="category_translations",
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


class Product(WorkspaceMixin, TimeStampedMixin):
    """Canonical, locale-agnostic Product. Price/stock/category shared
    across locales; name/slug/description live in ProductTranslation.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        Category, on_delete=models.SET_NULL, null=True, blank=True, related_name="products"
    )
    price = models.DecimalField(max_digits=10, decimal_places=2)
    stock = models.IntegerField(default=0)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft")

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        tr = self.translations.first()
        return tr.name if tr else f"<Product {self.pk}>"


class ProductTranslation(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="translations"
    )
    workspace = models.ForeignKey(
        "tenants.Workspace", on_delete=models.CASCADE,
        related_name="product_translations",
    )
    locale = models.CharField(max_length=10)
    slug = models.SlugField(max_length=255, blank=True)
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True)

    class Meta:
        unique_together = [
            ["product", "locale"],
            ["workspace", "locale", "slug"],
        ]
        ordering = ["locale"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name) or "product"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} [{self.locale}]"


class ProductImage(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="images"
    )
    image = models.ImageField(upload_to=hashed_product_image_upload)
    alt_text = models.CharField(max_length=255, blank=True)
    order = models.PositiveIntegerField(default=0)
    is_cover = models.BooleanField(default=False)

    class Meta:
        ordering = ["order"]

    def __str__(self):
        return f"{self.product} - Image {self.order}"
