from django.contrib.sessions.models import Session
from django.core.management.base import BaseCommand

from user_sessions.models import UserSession


class Command(BaseCommand):
    help = (
        "Delete UserSession rows whose underlying django_session row no "
        "longer exists. Run periodically (cron or scheduled task) so the "
        "shadow table doesn't grow unboundedly with orphan rows. The "
        "user-facing list endpoint already filters orphans out, so this "
        "is purely DB housekeeping."
    )

    def handle(self, *args, **options):
        valid_keys = set(Session.objects.values_list("session_key", flat=True))
        qs = UserSession.objects.exclude(session_key__in=valid_keys)
        count = qs.count()
        qs.delete()
        self.stdout.write(
            self.style.SUCCESS(
                f"prune_expired_sessions: deleted {count} orphan UserSession rows."
            )
        )
