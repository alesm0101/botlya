"""Middleware that updates `UserSession.last_activity_at` on each
authenticated request, throttled in-process so we don't write to the DB on
every single hit.

Trade-off: the throttle cache is per-process, so under multi-worker
production each worker can write once per throttle window per session.
That's still much cheaper than no throttle at all, and good enough until
we add a shared cache (Redis) — see ARCHITECTURE.md "Session shadow table".
"""

from django.conf import settings
from django.utils import timezone

from .models import UserSession

# Module-level cache of (session_key -> last write timestamp). Single-process
# only; intentionally not django.core.cache to avoid the round-trip cost.
_activity_cache: dict[str, "timezone.datetime"] = {}


class UserSessionActivityMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        # Run AFTER the view so we don't add latency to the response.
        try:
            self._maybe_touch(request)
        except Exception:
            # Bookkeeping must never break the request cycle. Log silently.
            pass
        return response

    def _maybe_touch(self, request) -> None:
        if not getattr(request, "user", None) or not request.user.is_authenticated:
            return
        session_key = getattr(request.session, "session_key", None)
        if not session_key:
            return

        threshold = getattr(settings, "USER_SESSION_ACTIVITY_THROTTLE_SECONDS", 60)
        now = timezone.now()
        cached = _activity_cache.get(session_key)
        if cached and (now - cached).total_seconds() < threshold:
            return

        updated = UserSession.objects.filter(session_key=session_key).update(
            last_activity_at=now,
        )
        if updated:
            _activity_cache[session_key] = now
