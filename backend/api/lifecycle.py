"""Helpers for soft-delete / restore / hard-delete safety checks.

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
from django.utils import timezone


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
