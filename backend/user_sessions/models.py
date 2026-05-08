import uuid

from django.conf import settings
from django.db import models


class UserSession(models.Model):
    """Shadow row that mirrors `django.contrib.sessions.Session` with extra
    metadata (User-Agent, IP, last activity) for the user-facing "Active
    sessions" UI in /profile.

    Authoritative session lifetime is still managed by `django_session`;
    rows here are kept in sync via login/logout signals + activity
    middleware. Orphans (rows whose `session_key` is no longer in
    `django_session`) are cleaned up by the `prune_expired_sessions`
    management command — see ticket 86c9q4u5z for the cron scheduling.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="sessions",
    )
    # max_length matches Django's Session.session_key (40 chars).
    session_key = models.CharField(max_length=40, unique=True, db_index=True)
    user_agent = models.CharField(max_length=512, blank=True)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    is_hijack = models.BooleanField(
        default=False,
        help_text=(
            "True when this session was created during a django-hijack acquire "
            "(staff impersonation). Filtered from the user-facing list in "
            "/profile but visible in /admin for support investigations."
        ),
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Manually managed by the activity middleware (we don't use auto_now=True
    # so we can throttle the writes). On creation it equals created_at.
    last_activity_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-last_activity_at"]

    def __str__(self):
        return f"{self.user.email} @ {self.ip_address or '?'} ({self.session_key[:8]}…)"
