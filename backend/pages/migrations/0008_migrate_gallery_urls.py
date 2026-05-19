"""Convert legacy `content.images` URL lists into PageBlockGalleryImage rows.

For each `gallery` PageBlock with no gallery_images yet, walks every
PageBlockTranslation, reads `content.images` (mixed list of strings or
{url, alt, caption} dicts), and materializes:

- a canonical PageBlockGalleryImage per unique URL (cover = first one);
- if the URL points inside MEDIA_URL and the file exists, the row stores the
  relative path in `image`; otherwise the row stores `external_url`;
- a PageBlockGalleryImageTranslation per (image, locale) for alt/caption.

Idempotent: blocks that already have gallery_images are skipped. Logs a
summary line per touched block via `logger.info`.

RELEASE NOTE — silently filtered legacy data:
- URLs whose path escapes MEDIA_ROOT (e.g. `/media/../../../etc/passwd`) are
  dropped (see `_resolve_media_path`, normpath + commonpath check).
- External URLs that don't pass `URLValidator(schemes=["http","https"])` —
  i.e. `javascript:`, `data:`, `file:`, `vbscript:` schemes — are dropped
  with a `logger.warning("skipping unsafe url=...")` entry but no DB row.
- Tenants who relied on `content.images` containing non-http(s) entries
  (rare; entry should never have reached prod via the API, only via
  manual ORM seeding) will see those entries vanish post-migration. They
  remain in the original `PageBlockTranslation.content` JSON untouched —
  the legacy data is filtered ON MATERIALISATION, not on copy-then-clean.

Reverse is `migrations.RunPython.noop` — a prior draft of this migration
shipped a destructive reverse that ran `.delete()` on every row in
PageBlockGalleryImage, which would have silently destroyed user data on
any rollback after new uploads landed.
"""
import logging
import os
from urllib.parse import urlparse

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import URLValidator
from django.db import migrations

logger = logging.getLogger("pages.migrations")
_url_validator = URLValidator(schemes=["http", "https"])


def _is_safe_external_url(url: str) -> bool:
    """Reject legacy entries with schemes that browsers shouldn't render
    (javascript:, data:, vbscript:, file:) before persisting to the new
    PageBlockGalleryImage.external_url column."""
    if not url:
        return False
    try:
        _url_validator(url)
        return True
    except ValidationError:
        return False


def _resolve_media_path(url: str) -> str | None:
    """Return a path relative to MEDIA_ROOT if `url` is hosted on this server
    and the file exists; else None. Path-traversal-safe — entries that
    escape MEDIA_ROOT are rejected."""
    if not url:
        return None
    parsed = urlparse(url)
    path = parsed.path or url
    media_url = settings.MEDIA_URL or "/media/"
    if not media_url.startswith("/"):
        media_url = "/" + media_url
    if not path.startswith(media_url):
        return None
    rel = path[len(media_url):]
    # Block traversal attempts: ".." segments, absolute paths after stripping
    # MEDIA_URL, or any normalization that walks outside MEDIA_ROOT.
    safe = os.path.normpath(rel)
    if safe.startswith("..") or os.path.isabs(safe) or safe == ".":
        return None
    abs_root = os.path.realpath(settings.MEDIA_ROOT)
    abs_path = os.path.realpath(os.path.join(abs_root, safe))
    # Ensure resolved path is inside MEDIA_ROOT.
    try:
        common = os.path.commonpath([abs_root, abs_path])
    except ValueError:
        return None
    if common != abs_root:
        return None
    if not os.path.exists(abs_path):
        return None
    return safe


def _normalize_entry(entry):
    """Coerce a legacy entry to {url, alt, caption}. Returns None if empty."""
    if isinstance(entry, str):
        url = entry.strip()
        return {"url": url, "alt": "", "caption": ""} if url else None
    if isinstance(entry, dict):
        url = str(entry.get("url") or "").strip()
        if not url:
            return None
        return {
            "url": url,
            "alt": str(entry.get("alt") or ""),
            "caption": str(entry.get("caption") or ""),
        }
    return None


def migrate_gallery_urls(apps, schema_editor):
    PageBlock = apps.get_model("pages", "PageBlock")
    PageBlockGalleryImage = apps.get_model("pages", "PageBlockGalleryImage")
    PageBlockGalleryImageTranslation = apps.get_model(
        "pages", "PageBlockGalleryImageTranslation",
    )

    blocks = PageBlock.objects.filter(block_type="gallery")
    touched = 0
    for block in blocks:
        if block.gallery_images.exists():
            continue
        # url -> (canonical row, per-locale {alt, caption})
        per_url: dict[str, dict] = {}
        order_index: list[str] = []
        for tr in block.translations.all():
            entries = (tr.content or {}).get("images") or []
            if not isinstance(entries, list):
                continue
            for entry in entries:
                normalized = _normalize_entry(entry)
                if normalized is None:
                    continue
                url = normalized["url"]
                if url not in per_url:
                    per_url[url] = {"locales": {}}
                    order_index.append(url)
                per_url[url]["locales"][tr.locale] = {
                    "alt": normalized["alt"],
                    "caption": normalized["caption"],
                }

        if not per_url:
            continue

        # Cache the resolution once per URL so the print summary doesn't
        # re-walk the filesystem for every counter.
        resolved = [(url, _resolve_media_path(url)) for url in order_index]
        for idx, (url, rel) in enumerate(resolved):
            img_kwargs = {"block": block, "order": idx, "is_cover": (idx == 0)}
            if rel is not None:
                img_kwargs["image"] = rel
            elif _is_safe_external_url(url):
                img_kwargs["external_url"] = url
            else:
                # Legacy entry with an unsafe scheme (javascript:/data:/file:
                # /vbscript:) or a malformed URL. Skip — don't materialize it.
                logger.warning(
                    "  [gallery-migration] block=%s skipping unsafe url=%r",
                    block.pk, url,
                )
                continue
            gallery_image = PageBlockGalleryImage.objects.create(**img_kwargs)
            for locale, payload in per_url[url]["locales"].items():
                if not payload["alt"] and not payload["caption"]:
                    continue
                PageBlockGalleryImageTranslation.objects.create(
                    gallery_image=gallery_image,
                    locale=locale,
                    alt=payload["alt"][:255],
                    caption=payload["caption"],
                )
        touched += 1
        media_count = sum(1 for _, rel in resolved if rel is not None)
        external_count = len(resolved) - media_count
        logger.info(
            "  [gallery-migration] block=%s images=%d (media=%d, external=%d)",
            block.pk, len(resolved), media_count, external_count,
        )
    if touched:
        logger.info("  [gallery-migration] %d block(s) populated", touched)


class Migration(migrations.Migration):

    dependencies = [
        ("pages", "0007_pageblockgalleryimage_and_more"),
    ]

    operations = [
        # Reverse is intentionally a true no-op. A previous draft of this
        # migration shipped a destructive reverse that deleted every row in
        # PageBlockGalleryImage — including rows added via the API after the
        # forward migration ran. That would silently destroy user data on
        # any rollback. Schema rollback should be handled by reverting
        # migration 0007 (which drops the table) plus a restore from backup
        # if needed.
        migrations.RunPython(migrate_gallery_urls, migrations.RunPython.noop),
    ]
