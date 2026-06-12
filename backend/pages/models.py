import os
import uuid

from django.contrib.postgres.fields import ArrayField
from django.core.validators import URLValidator
from django.db import models, transaction
from django.db.models import Q, UniqueConstraint
from django.utils import timezone
from django.utils.text import slugify


def _ext(filename: str) -> str:
    return os.path.splitext(filename or "")[1].lower()


def hashed_block_image_upload(_instance, filename):
    """Random UUID filename for PageBlock.image (hero/image blocks).

    Storing files under random names defeats URL enumeration of /media
    even when the directory is served unauthenticated (dev) and prevents
    collisions when two tenants upload files with the same original name.
    """
    return f"pages/blocks/{uuid.uuid4().hex}{_ext(filename)}"


def hashed_gallery_image_upload(_instance, filename):
    """Random UUID filename for PageBlockGalleryImage.image. See
    `hashed_block_image_upload` for rationale."""
    return f"pages/blocks/gallery/{uuid.uuid4().hex}{_ext(filename)}"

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

TRANSLATION_STATUS_CHOICES = [
    ("draft", "Draft"),
    ("published", "Published"),
    ("stale", "Stale"),
]

PAGE_TYPE_CHOICES = [
    ("page", "Page"),
    ("service", "Service"),
]


class Page(WorkspaceMixin, TimeStampedMixin, SoftDeleteMixin):
    """Canonical, locale-agnostic Page.

    Text + slug fields live in PageTranslation. One Page row groups all
    its locale variants. A page of type='service' is the landing for a
    Service (1-to-1 at the canonical level).
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    type = models.CharField(max_length=20, choices=PAGE_TYPE_CHOICES, default="page")
    linked_service = models.ForeignKey(
        "services.Service",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="linked_pages",
    )
    parent = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="children"
    )
    order = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft")

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["order"]
        constraints = [
            UniqueConstraint(
                fields=["linked_service"],
                condition=Q(linked_service__isnull=False),
                name="unique_landing_per_service",
            ),
        ]

    def __str__(self):
        tr = self.translations.first()
        return tr.title if tr else f"<Page {self.pk}>"

    def soft_delete(self):
        """Cascade soft-delete to LIVE translations and blocks atomically.

        Children that were already individually trashed keep their own
        `deleted_at` so a later page restore does not resurrect them — the
        shared cascade timestamp is what groups "deleted together" rows.
        """
        now = timezone.now()
        with transaction.atomic():
            self.deleted_at = now
            self.save(update_fields=["deleted_at"])
            PageTranslation.all_objects.filter(
                page=self, deleted_at__isnull=True,
            ).update(deleted_at=now)
            block_ids = list(
                PageBlock.all_objects.filter(
                    page=self, deleted_at__isnull=True,
                ).values_list("pk", flat=True),
            )
            if block_ids:
                PageBlock.all_objects.filter(pk__in=block_ids).update(deleted_at=now)
                PageBlockTranslation.all_objects.filter(
                    block_id__in=block_ids, deleted_at__isnull=True,
                ).update(deleted_at=now)

    def restore(self):
        """Cascade restore ONLY to children sharing this page's cascade
        timestamp. Restoring every trashed child would (a) resurrect rows the
        user deleted individually before trashing the page and (b) flip two
        trashed rows of the same (page, locale) live at once, violating the
        live-only unique constraints (IntegrityError).
        """
        cascade_ts = self.deleted_at
        with transaction.atomic():
            self.deleted_at = None
            self.save(update_fields=["deleted_at"])
            PageTranslation.all_objects.filter(
                page=self, deleted_at=cascade_ts,
            ).update(deleted_at=None)
            block_ids = list(
                PageBlock.all_objects.filter(
                    page=self, deleted_at=cascade_ts,
                ).values_list("pk", flat=True),
            )
            if block_ids:
                PageBlock.all_objects.filter(pk__in=block_ids).update(deleted_at=None)
                PageBlockTranslation.all_objects.filter(
                    block_id__in=block_ids, deleted_at=cascade_ts,
                ).update(deleted_at=None)


class PageTranslation(SoftDeleteMixin, TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    page = models.ForeignKey(Page, on_delete=models.CASCADE, related_name="translations")
    workspace = models.ForeignKey(
        "tenants.Workspace", on_delete=models.CASCADE, related_name="page_translations"
    )
    locale = models.CharField(max_length=10)
    slug = models.SlugField(max_length=255, blank=True)
    title = models.CharField(max_length=255)
    subtitle = models.CharField(max_length=255, blank=True)
    description = models.TextField(blank=True)
    short_description = models.CharField(max_length=300, blank=True)
    meta_title = models.CharField(max_length=255, blank=True)
    meta_description = models.TextField(blank=True)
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
                fields=["page", "locale"],
                condition=Q(deleted_at__isnull=True),
                name="uniq_page_translation_page_locale_live",
            ),
            UniqueConstraint(
                fields=["workspace", "locale", "slug"],
                condition=Q(deleted_at__isnull=True),
                name="uniq_page_translation_ws_locale_slug_live",
            ),
        ]
        ordering = ["locale"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(self.title) or "page"
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.title} [{self.locale}]"


class PageBlock(SoftDeleteMixin, TimeStampedMixin):
    """Shared block structure across locales.

    Layout (order, block_type, image) is canonical. Translatable content
    lives in PageBlockTranslation. `disabled_locales` controls visibility:
    empty list = visible in all workspace locales (default); listing a
    locale excludes the block from that locale's public render.
    """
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

    page = models.ForeignKey(Page, on_delete=models.CASCADE, related_name="blocks")
    block_type = models.CharField(max_length=20, choices=BLOCK_TYPE_CHOICES)
    image = models.ImageField(upload_to=hashed_block_image_upload, blank=True)
    order = models.PositiveIntegerField(default=0)
    disabled_locales = ArrayField(
        models.CharField(max_length=10), default=list, blank=True,
    )

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        ordering = ["order"]

    def __str__(self):
        return f"{self.page} - {self.get_block_type_display()} ({self.order})"

    def is_enabled_for_locale(self, locale: str) -> bool:
        return locale not in (self.disabled_locales or [])

    def soft_delete(self):
        """Soft-delete the block and cascade to its translations.

        Gallery images do not carry SoftDeleteMixin (matches ProductImage):
        they remain attached to the soft-deleted block and re-appear if the
        block is restored. The default manager already hides this block from
        public/admin lists.
        """
        now = timezone.now()
        with transaction.atomic():
            self.deleted_at = now
            self.save(update_fields=["deleted_at"])
            PageBlockTranslation.all_objects.filter(
                block=self, deleted_at__isnull=True,
            ).update(deleted_at=now)

    def restore(self):
        # Timestamp-matched cascade — see Page.restore for the rationale.
        cascade_ts = self.deleted_at
        with transaction.atomic():
            self.deleted_at = None
            self.save(update_fields=["deleted_at"])
            PageBlockTranslation.all_objects.filter(
                block=self, deleted_at=cascade_ts,
            ).update(deleted_at=None)


class PageBlockTranslation(SoftDeleteMixin, TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    block = models.ForeignKey(
        PageBlock, on_delete=models.CASCADE, related_name="translations"
    )
    locale = models.CharField(max_length=10)
    content = models.JSONField(default=dict, blank=True)

    objects = SoftDeleteManager()
    all_objects = AllObjectsManager()

    class Meta:
        # Conditional (live rows only) so a soft-deleted row never blocks
        # recreating a translation for the same block + locale.
        constraints = [
            UniqueConstraint(
                fields=["block", "locale"],
                condition=Q(deleted_at__isnull=True),
                name="uniq_page_block_translation_block_locale_live",
            ),
        ]
        ordering = ["locale"]

    def __str__(self):
        return f"{self.block} [{self.locale}]"


def _validate_safe_link(value: str) -> None:
    """Allow http(s), mailto, tel, or root-relative paths. Reject schemes
    that would execute in a browser (javascript:, data:, vbscript:, file:),
    protocol-relative URLs (//host/path), the WHATWG `\\`-equivalent
    bypass (/\\host/path), and URLs containing embedded TAB / CR / LF —
    browsers strip those chars during parsing per the WHATWG URL spec, so
    `/<TAB>\\host` collapses to `/\\host` which navigates off-origin."""
    from django.core.exceptions import ValidationError as DjangoValidationError

    err = DjangoValidationError(
        "Link must be a root-relative path or use one of: "
        "http, https, mailto, tel.",
    )
    if not value:
        return
    # Reject embedded ASCII tab / CR / LF — browsers strip these during URL
    # parsing, so `/<TAB>\\evil.com` becomes a protocol-relative URL after the
    # browser's normalization step.
    if any(c in value for c in "\t\r\n"):
        raise err
    stripped = value.strip()
    if not stripped:
        return
    if stripped.startswith("/"):
        # `//host/x` is protocol-relative; `/\host/x` is the WHATWG-defined
        # backslash equivalent that browsers normalise to `//host/x`. Both
        # navigate off-origin.
        if stripped.startswith("//") or (len(stripped) > 1 and stripped[1] == "\\"):
            raise err
        return
    parsed_scheme = (
        stripped.split(":", 1)[0].strip().lower() if ":" in stripped else ""
    )
    if parsed_scheme in {"http", "https", "mailto", "tel"}:
        return
    raise err


class PageBlockGalleryImage(TimeStampedMixin):
    """One image entry inside a `gallery`-type PageBlock.

    Canonical row (FK + file/URL + ordering + cover flag) is locale-agnostic;
    per-locale alt/caption text lives in PageBlockGalleryImageTranslation,
    matching the Option B pattern used by every other content model.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    block = models.ForeignKey(
        PageBlock, on_delete=models.CASCADE, related_name="gallery_images"
    )
    image = models.ImageField(
        upload_to=hashed_gallery_image_upload, blank=True,
    )
    # Default URLField allows http/https/ftp/ftps. Gallery images get rendered
    # straight into <img src> and <a href>; ftp(s) is dead in modern browsers
    # and brings no value here. Lock the allowlist down to http/https.
    external_url = models.URLField(
        blank=True,
        validators=[URLValidator(schemes=["http", "https"])],
    )
    order = models.PositiveIntegerField(default=0)
    is_cover = models.BooleanField(default=False)

    class Meta:
        ordering = ["-is_cover", "order"]
        constraints = [
            # At most one cover per block. Enforced at DB level so two
            # concurrent POSTs with is_cover=True can't both succeed and
            # leave the gallery with two cover rows. The viewset still
            # demotes prior covers in a transaction for the common path —
            # this constraint is the safety net.
            UniqueConstraint(
                fields=["block"],
                condition=Q(is_cover=True),
                name="unique_cover_per_block",
            ),
        ]
        indexes = [
            # Hot listing path filters by block and orders by (-is_cover, order).
            models.Index(fields=["block", "-is_cover", "order"], name="pblk_gi_block_cover_idx"),
        ]

    def __str__(self):
        return f"{self.block} image {self.order}"


class PageBlockGalleryImageTranslation(TimeStampedMixin):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gallery_image = models.ForeignKey(
        PageBlockGalleryImage, on_delete=models.CASCADE, related_name="translations"
    )
    locale = models.CharField(max_length=10)
    alt = models.CharField(max_length=255, blank=True)
    caption = models.TextField(blank=True)
    # Optional per-image link. The public renderer surfaces both fields; the
    # consumer frontend decides whether the link wraps the whole image (when
    # `link_label` is empty) or renders as an overlay button (when set).
    link_url = models.CharField(
        max_length=500, blank=True, validators=[_validate_safe_link],
    )
    link_label = models.CharField(max_length=255, blank=True)

    class Meta:
        unique_together = [["gallery_image", "locale"]]
        ordering = ["locale"]

    def __str__(self):
        return f"{self.gallery_image} [{self.locale}]"
