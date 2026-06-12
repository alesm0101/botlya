"""Delete orphaned media files — files in MEDIA_ROOT that no DB row
(live OR soft-deleted) references anymore.

The signal layer (core/files.py) deletes files on commit when their row is
hard-deleted or the image is replaced; this janitor is the completeness
guarantee for what that layer cannot cover:

- the historical backlog orphaned before the signal layer landed,
- post-commit storage failures (logged best-effort deletes),
- crashes between the commit and the on_commit callback.

Only the known upload prefixes are scanned — anything else under MEDIA_ROOT
is never touched. Files newer than --min-age-hours (mtime) are skipped so an
upload whose transaction has not committed yet is never swept; 0 is REFUSED
unless --force is also passed (never use it in production). Per-file OS
errors (permissions, I/O) are reported and counted without aborting the
sweep; negative --min-age-hours raises CommandError (non-zero exit for cron
monitoring).

Recommended cron (weekly, Sunday 04:00 UTC):

    0 4 * * 0  cd /app && python manage.py purge_orphan_media

NOTE: walks the local filesystem (FileSystemStorage). If media storage moves
to S3/GCS, replace the os.walk scan with storage.listdir pagination.
"""
import os
import time

from django.apps import apps
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from core.files import MEDIA_CLEANUP_REGISTRY

# Subtrees of MEDIA_ROOT owned by the registry models. pages/blocks/ also
# covers pages/blocks/gallery/ (nested).
SCAN_PREFIXES = (
    "pages/blocks",
    "products/images",
    "services",
    "tenants/logos",
)


def referenced_file_names():
    """Every file name referenced by a registry model row — including
    soft-deleted rows: a trashed page/service/product still owns its files
    (they must survive for restore; purge_deleted hard-deletes the rows
    eventually, which fires the signal layer)."""
    names = set()
    for model_label, field_names in MEDIA_CLEANUP_REGISTRY.items():
        model = apps.get_model(model_label)
        manager = getattr(model, "all_objects", model._default_manager)
        for field_name in field_names:
            names.update(
                manager.exclude(**{field_name: ""})
                .values_list(field_name, flat=True)
            )
    return names


class Command(BaseCommand):
    help = (
        "Delete media files not referenced by any DB row (live or trashed). "
        "Scans only the known upload prefixes. Safe to run as often as you like."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--min-age-hours", type=int, default=24,
            help="Skip files modified within the last N hours (default 24) — "
                 "protects uploads whose transaction has not committed yet.",
        )
        parser.add_argument(
            "--dry-run", action="store_true",
            help="List what would be deleted without touching anything.",
        )
        parser.add_argument(
            "--force", action="store_true",
            help="Required together with --min-age-hours 0 — sweeping without "
                 "an age guard deletes files of uploads whose transaction has "
                 "not committed yet.",
        )

    def handle(self, *args, **opts):
        media_root = settings.MEDIA_ROOT
        dry_run = opts["dry_run"]
        min_age_hours = opts["min_age_hours"]
        # CommandError → non-zero exit so cron/monitoring sees the failure.
        if min_age_hours < 0:
            raise CommandError("--min-age-hours cannot be negative.")
        if min_age_hours == 0 and not opts["force"]:
            raise CommandError(
                "--min-age-hours 0 sweeps files from uploads whose transaction "
                "has not committed yet — pass --force if you really mean it.",
            )
        if min_age_hours == 0:
            self.stdout.write(self.style.WARNING(
                "min-age-hours=0: files from uploads whose transaction has "
                "not committed yet WILL be swept — unsafe with live traffic.",
            ))
        cutoff = time.time() - min_age_hours * 3600
        referenced = referenced_file_names()

        removed = skipped_fresh = kept = failed = 0
        for prefix in SCAN_PREFIXES:
            base = os.path.join(media_root, prefix)
            if not os.path.isdir(base):
                continue
            for dirpath, _dirnames, filenames in os.walk(base):
                for filename in filenames:
                    path = os.path.join(dirpath, filename)
                    # Storage names are POSIX-relative to MEDIA_ROOT.
                    name = os.path.relpath(path, media_root).replace(os.sep, "/")
                    if name in referenced:
                        kept += 1
                        continue
                    # A concurrent on_commit delete (live server) can remove
                    # the file between the walk listing and the stat/remove —
                    # already-gone is success, never a crashed sweep. Other
                    # OS errors (permissions, I/O) skip the file, never abort.
                    try:
                        if os.path.getmtime(path) > cutoff:
                            skipped_fresh += 1
                            continue
                        if dry_run:
                            self.stdout.write(self.style.WARNING(f"would delete {name}"))
                        else:
                            os.remove(path)
                    except FileNotFoundError:
                        continue
                    except OSError as exc:
                        failed += 1
                        # strerror only — `exc` itself embeds the absolute
                        # filesystem path (cron stderr is often mailed).
                        self.stderr.write(self.style.WARNING(
                            f"could not delete {name}: "
                            f"{type(exc).__name__}: {exc.strerror or 'error'}",
                        ))
                        continue
                    removed += 1

        verb = "would delete" if dry_run else "deleted"
        summary = (
            f"{verb} {removed} orphaned file(s); kept {kept} referenced, "
            f"skipped {skipped_fresh} newer than {opts['min_age_hours']}h."
        )
        if failed:
            summary += f" {failed} file(s) could not be deleted (see stderr)."
        self.stdout.write(self.style.SUCCESS(summary))
        if dry_run:
            self.stdout.write(self.style.NOTICE(
                "Dry run — nothing was deleted. Re-run without --dry-run to commit.",
            ))
