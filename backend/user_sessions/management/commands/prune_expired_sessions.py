from django.contrib.sessions.models import Session
from django.core.management.base import BaseCommand
from django.utils import timezone

from user_sessions.models import UserSession


class Command(BaseCommand):
    help = (
        "Delete UserSession rows whose underlying django_session row is "
        "either missing OR expired. Run periodically so the shadow table "
        "doesn't grow unboundedly. The user-facing list endpoint already "
        "filters these out, so this is purely DB housekeeping. Independent "
        "from `clearsessions` — we don't want to depend on its schedule."
    )

    def handle(self, *args, **options):
        # Only treat NON-expired Django sessions as "live". Expired-but-
        # not-yet-deleted sessions (clearsessions hasn't run yet) are
        # already useless — their UserSession rows can be pruned now.
        live_keys = set(
            Session.objects
            .filter(expire_date__gt=timezone.now())
            .values_list("session_key", flat=True)
        )
        qs = UserSession.objects.exclude(session_key__in=live_keys)
        count = qs.count()
        qs.delete()
        self.stdout.write(
            self.style.SUCCESS(
                f"prune_expired_sessions: deleted {count} orphan UserSession rows."
            )
        )
