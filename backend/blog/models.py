import uuid

from django.conf import settings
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


class PostCategory(WorkspaceMixin, TimeStampedMixin):
    """Canonical, locale-agnostic Post category. Name + slug in translations."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        verbose_name_plural = "post categories"
        ordering = ["created_at"]

    def __str__(self):
        tr = self.translations.first()
        return tr.name if tr else f"<PostCategory {self.pk}>"


class PostCategoryTranslation(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        PostCategory, on_delete=models.CASCADE, related_name="translations"
    )
    workspace = models.ForeignKey(
        "tenants.Workspace", on_delete=models.CASCADE,
        related_name="post_category_translations",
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


class Post(SoftDeleteMixin, WorkspaceMixin, TimeStampedMixin):
    """Canonical, locale-agnostic Post. Title/slug/content live in translations."""
    STATUS_CHOICES = [
        ("draft", "Draft"),
        ("published", "Published"),
        ("scheduled", "Scheduled"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    category = models.ForeignKey(
        PostCategory, on_delete=models.SET_NULL, null=True, blank=True, related_name="posts"
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="posts"
    )
    featured = models.BooleanField(default=False)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft")
    published_at = models.DateTimeField(null=True, blank=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["-published_at"]

    def __str__(self):
        tr = self.translations.first()
        return tr.title if tr else f"<Post {self.pk}>"

    def soft_delete(self):
        """Cascade soft-delete to LIVE translations atomically (mirrors
        Page). Individually trashed translations keep their `deleted_at`."""
        now = timezone.now()
        with transaction.atomic():
            self.deleted_at = now
            self.save(update_fields=["deleted_at"])
            PostTranslation.all_objects.filter(
                post=self, deleted_at__isnull=True,
            ).update(deleted_at=now)

    def restore(self):
        """Timestamp-matched cascade restore (see Page.restore)."""
        cascade_ts = self.deleted_at
        with transaction.atomic():
            self.deleted_at = None
            self.save(update_fields=["deleted_at"])
            PostTranslation.all_objects.filter(
                post=self, deleted_at=cascade_ts,
            ).update(deleted_at=None)


class PostTranslation(SoftDeleteMixin, TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    post = models.ForeignKey(
        Post, on_delete=models.CASCADE, related_name="translations"
    )
    workspace = models.ForeignKey(
        "tenants.Workspace", on_delete=models.CASCADE, related_name="post_translations"
    )
    locale = models.CharField(max_length=10)
    slug = models.SlugField(max_length=255, blank=True)
    title = models.CharField(max_length=255)
    content = models.TextField()
    excerpt = models.TextField(blank=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        # Conditional (live rows only) so a soft-deleted row never blocks
        # recreating the same locale/slug — the slug is released on delete.
        constraints = [
            UniqueConstraint(
                fields=["post", "locale"],
                condition=Q(deleted_at__isnull=True),
                name="uniq_post_translation_post_locale_live",
            ),
            UniqueConstraint(
                fields=["workspace", "locale", "slug"],
                condition=Q(deleted_at__isnull=True),
                name="uniq_post_translation_ws_locale_slug_live",
            ),
        ]
        ordering = ["locale"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.title) or "post"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.title} [{self.locale}]"
