"""Helpers for soft-delete / restore / hard-delete safety checks and
restore-time slug conflict resolution.

Soft-delete model:
- `Page.status='archived'` → intentional retirement, kept indefinitely.
- `Page.deleted_at IS NOT NULL` → soft-deleted, hidden from default queries,
  hard-deleted by the `purge_deleted` management command after N days.

Cascade rules:
- Soft-deleting a Page also soft-deletes its PageTranslations and PageBlocks
  (and PageBlockTranslations) atomically. Restoring within the purge window
  reverses the cascade.
- Soft-deleting a Service cascades to its ServiceTranslations.
- Translations and blocks can be soft-deleted individually too.

Hard-delete safety: when the user confirms permanent deletion from the trash,
we surface 409 with a structured `{error, details}` body if blocking
associations exist (live children, future appointments, etc.) so the client
can show an actionable error.
"""
import uuid

from django.utils import timezone


def translation_slug_conflicts(model, translations, parent_fk):
    """Conflicts between soft-deleted translation rows about to be restored
    and LIVE rows sharing their `(workspace, locale, slug)`.

    The conditional unique constraints only cover live rows, so a slug
    released by a soft-delete may have been reused — restoring without
    checking would raise IntegrityError mid-flip. Returns a list of
    `{locale, slug, held_by}` dicts (`held_by` = the live row's parent id)
    for the client to render; empty list means the restore is safe.
    """
    conflicts = []
    for tr in translations:
        clash = (
            model.objects.filter(
                workspace_id=tr.workspace_id, locale=tr.locale, slug=tr.slug,
            )
            .exclude(pk=tr.pk)
            .first()
        )
        if clash is not None:
            conflicts.append({
                "locale": tr.locale,
                "slug": tr.slug,
                "held_by": str(getattr(clash, f"{parent_fk}_id")),
            })
    return conflicts


def suffix_conflicting_slugs(model, translations):
    """Re-slug (`home` → `home-2`) every about-to-be-restored translation
    whose slug is now held by a live row. Mutates the rows WHILE they are
    still soft-deleted (the conditional constraint ignores deleted rows, so
    saving the new slug cannot collide) — callers flip `deleted_at` after.

    The live row's URL is never touched: the item coming back from the
    trash is the one that yields.
    """
    for tr in translations:
        base = tr.slug
        live = model.objects.filter(
            workspace_id=tr.workspace_id, locale=tr.locale,
        ).exclude(pk=tr.pk)
        if not live.filter(slug=base).exists():
            continue
        for i in range(2, 100):
            candidate = f"{base}-{i}"
            if not live.filter(slug=candidate).exists():
                tr.slug = candidate
                break
        else:
            # Pathological namespace exhaustion — guarantee termination.
            tr.slug = f"{base}-{uuid.uuid4().hex[:8]}"
        tr.save(update_fields=["slug"])


def page_hard_delete_blockers(page):
    """Return a structured dict of associations that would block hard-delete.

    `page` is expected to be a soft-deleted Page (in trash). Empty dict means
    safe to delete.
    """
    blockers = {}
    # Live (non-deleted) child pages that point to this one as their parent.
    live_children = list(
        page.children.filter(deleted_at__isnull=True).values_list("pk", flat=True),
    )
    if live_children:
        blockers["children"] = [str(pk) for pk in live_children]
    # If a service has this page as its landing, the FK is SET_NULL so it's
    # not strictly blocking, but we surface it as a soft warning.
    if page.linked_service_id is not None:
        blockers["linked_service"] = str(page.linked_service_id)
    return blockers


def service_hard_delete_blockers(service):
    """Return a structured dict of associations that would block service hard-delete.

    Future appointments are blocking (would cascade-delete booking history).
    Linked landing page is a soft warning (FK CASCADE on hard delete will
    drop the canonical landing relationship).
    """
    blockers = {}
    future = service.appointments.filter(
        starts_at__gte=timezone.now(),
        status__in=("pending", "confirmed"),
    ).count()
    if future:
        blockers["future_appointments"] = future
    if service.linked_pages.filter(deleted_at__isnull=True).exists():
        blockers["linked_pages"] = list(
            service.linked_pages.filter(
                deleted_at__isnull=True,
            ).values_list("pk", flat=True).all(),
        )
        blockers["linked_pages"] = [str(pk) for pk in blockers["linked_pages"]]
    return blockers
