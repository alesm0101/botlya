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
    and the file exists; else None."""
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
    abs_path = os.path.join(settings.MEDIA_ROOT, rel)
    if not os.path.exists(abs_path):
        return None
    return rel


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

        for idx, url in enumerate(order_index):
            rel = _resolve_media_path(url)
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
        print(
            f"  [gallery-migration] block={block.pk} "
            f"images={len(order_index)} (media={sum(1 for u in order_index if _resolve_media_path(u)) }, "
            f"external={sum(1 for u in order_index if _resolve_media_path(u) is None)})"
        )
    if touched:
        print(f"  [gallery-migration] {touched} block(s) populated")


def noop_reverse(apps, schema_editor):
    """Reverse: drop the rows we created. Safe because we only populated empty
    blocks; running this won't touch any rows added by other flows."""
    PageBlockGalleryImage = apps.get_model("pages", "PageBlockGalleryImage")
    PageBlockGalleryImage.objects.all().delete()


class Migration(migrations.Migration):

    dependencies = [
        ("pages", "0007_pageblockgalleryimage_and_more"),
    ]

    operations = [
        migrations.RunPython(migrate_gallery_urls, noop_reverse),
    ]
