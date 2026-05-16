"""Convert legacy `content.images` URL lists into PageBlockGalleryImage rows.

For each `gallery` PageBlock with no gallery_images yet, walks every
PageBlockTranslation, reads `content.images` (mixed list of strings or
{url, alt, caption} dicts), and materializes:

- a canonical PageBlockGalleryImage per unique URL (cover = first one);
- if the URL points inside MEDIA_URL and the file exists, the row stores the
  relative path in `image`; otherwise the row stores `external_url`;
- a PageBlockGalleryImageTranslation per (image, locale) for alt/caption.

Idempotent: blocks that already have gallery_images are skipped. Prints a
summary line per touched block.
"""
import os
from urllib.parse import urlparse

from django.conf import settings
from django.db import migrations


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
            else:
                img_kwargs["external_url"] = url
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
        print(
            f"  [gallery-migration] block={block.pk} "
            f"images={len(resolved)} (media={media_count}, external={external_count})"
        )
    if touched:
        print(f"  [gallery-migration] {touched} block(s) populated")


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
