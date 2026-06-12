"""Hard-delete soft-deleted rows older than the configured retention window.

Default window: 30 days. Per-model overrides via flags. Idempotent. Includes a
`--dry-run` flag that prints what would be removed without writing to the DB or
filesystem.

Recommended cron entry (daily at 03:00 UTC):

    0 3 * * *  cd /app && python manage.py purge_deleted

When Celery is added to the project, wire this as a periodic task instead.
"""
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.utils import timezone

from blog.models import Post, PostTranslation
from pages.models import Page, PageBlock, PageBlockTranslation, PageTranslation
from products.models import Product, ProductTranslation
from services.models import Service, ServiceTranslation
from tenants.models import Workspace


# (Model, friendly name, default-window override flag dest, default days)
TARGETS = [
    (Workspace, "workspaces", "workspace_days", None),
    (Page, "pages", "page_days", None),
    (Service, "services", "service_days", None),
    (Product, "products", "product_days", None),
    (Post, "posts", "post_days", None),
    (PageTranslation, "page_translations", "translation_days", None),
    (ServiceTranslation, "service_translations", "translation_days", None),
    (ProductTranslation, "product_translations", "translation_days", None),
    (PostTranslation, "post_translations", "translation_days", None),
    (PageBlock, "page_blocks", "block_days", None),
    (PageBlockTranslation, "page_block_translations", "block_days", None),
]


class Command(BaseCommand):
    help = (
        "Hard-delete soft-deleted rows whose deleted_at is older than the "
        "retention window. Default 30 days. Run safely as often as you like."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--days", type=int, default=None,
            help=(
                "Default retention window in days. "
                "When omitted, falls back to settings.PURGE_RETENTION_DAYS "
                "(env PURGE_RETENTION_DAYS, default 30)."
            ),
        )
        parser.add_argument(
            "--workspace-days", type=int, default=None,
            help="Override window for Workspace rows. Hard-deleting a workspace "
                 "cascades to ALL its content (pages, services, posts, products, "
                 "memberships, api keys, etc.) via FK CASCADE.",
        )
        parser.add_argument(
            "--page-days", type=int, default=None,
            help="Override window for Page rows.",
        )
        parser.add_argument(
            "--service-days", type=int, default=None,
            help="Override window for Service rows.",
        )
        parser.add_argument(
            "--product-days", type=int, default=None,
            help="Override window for Product rows.",
        )
        parser.add_argument(
            "--post-days", type=int, default=None,
            help="Override window for Post rows.",
        )
        parser.add_argument(
            "--translation-days", type=int, default=None,
            help="Override window for Page/Service/Product/Post translation rows.",
        )
        parser.add_argument(
            "--block-days", type=int, default=None,
            help="Override window for PageBlock and PageBlockTranslation rows.",
        )
        parser.add_argument(
            "--dry-run", action="store_true",
            help="Show counts and IDs without deleting anything.",
        )

    def handle(self, *args, **opts):
        default_days = opts["days"] if opts["days"] is not None else settings.PURGE_RETENTION_DAYS
        dry_run = opts["dry_run"]
        now = timezone.now()
        total = 0

        for model, name, override_key, _ in TARGETS:
            override = opts.get(override_key)
            days = override if override is not None else default_days
            cutoff = now - timedelta(days=days)
            qs = model.all_objects.filter(deleted_at__lt=cutoff)
            count = qs.count()
            if count == 0:
                self.stdout.write(self.style.SUCCESS(
                    f"{name}: 0 rows older than {days}d (cutoff {cutoff.isoformat()})",
                ))
                continue
            if dry_run:
                ids = list(qs.values_list("pk", flat=True)[:10])
                more = "" if count <= 10 else f" (showing first 10 of {count})"
                self.stdout.write(self.style.WARNING(
                    f"{name}: would purge {count} rows older than {days}d{more}",
                ))
                for pk in ids:
                    self.stdout.write(f"  - {pk}")
            else:
                deleted, _ = qs.delete()
                self.stdout.write(self.style.SUCCESS(
                    f"{name}: purged {count} rows (cascade total {deleted})",
                ))
                total += count

        if dry_run:
            self.stdout.write(self.style.NOTICE(
                "Dry run — nothing was deleted. Re-run without --dry-run to commit.",
            ))
        else:
            self.stdout.write(self.style.SUCCESS(f"Purged {total} primary rows."))
