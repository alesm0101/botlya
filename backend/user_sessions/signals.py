import time

from django.contrib.auth.signals import user_logged_in, user_logged_out
from django.dispatch import receiver
from hijack.signals import hijack_started

from core.client_ip import client_ip

from .models import UserSession


def _client_ip(request):
    # Same right-most, NUM_PROXIES-aware rule as axes and DRF throttles.
    return client_ip(request)


@receiver(user_logged_in)
def on_user_logged_in(sender, request, user, **kwargs):
    """Create a UserSession row whenever a successful login attaches the
    user to a session. Idempotent on the (session_key) unique constraint."""
    if request is None or not getattr(request, "session", None):
        return
    session_key = request.session.session_key
    if not session_key:
        # Django creates the key lazily; touch session to force creation.
        request.session.save()
        session_key = request.session.session_key
    if not session_key:
        return  # Should not happen, but keep the signal harmless.

    user_agent = (request.META.get("HTTP_USER_AGENT") or "")[:512]
    ip = _client_ip(request)

    # Note: `is_hijack` stays False here. django-hijack's acquire flow
    # fires `user_logged_in` for the target BEFORE pushing onto
    # `request.session["hijack_history"]`, so checking the session here
    # would always see an empty history. The `hijack_started` handler
    # below flips the flag on the freshly-created row.
    UserSession.objects.update_or_create(
        session_key=session_key,
        defaults={
            "user": user,
            "user_agent": user_agent,
            "ip_address": ip,
            "is_hijack": False,
        },
    )


@receiver(hijack_started)
def on_hijack_started(sender, hijacker, hijacked, request, **kwargs):
    """Mark the just-created UserSession row as a hijack so it's filtered
    out of the target user's `/profile` listing.

    Sequence during `/hijack/acquire/`:
    1. Django logs the staff out, then `login(target)` fires `user_logged_in`.
    2. Our `on_user_logged_in` handler creates a UserSession with `is_hijack=False`.
    3. django-hijack pushes the original PK onto `request.session["hijack_history"]`.
    4. django-hijack fires `hijack_started` (this handler).
    Here we have the right session_key on the request, so we flip the row.
    """
    if request is None or not getattr(request, "session", None):
        return
    session_key = request.session.session_key
    if not session_key:
        return
    UserSession.objects.filter(session_key=session_key).update(is_hijack=True)


@receiver(user_logged_out)
def on_user_logged_out(sender, request, user, **kwargs):
    if request is None or not getattr(request, "session", None):
        return
    session_key = request.session.session_key
    if session_key:
        UserSession.objects.filter(session_key=session_key).delete()


@receiver(user_logged_in)
def stamp_auth_time(sender, request, user, **kwargs):
    """Remember when this session last proved the user's identity (password,
    OTP, Google). Sensitive changes for accounts without a password require a
    recent one (`api.views_auth.request_email_change_view`)."""
    # Hijack acquire/release log in through `login()` too, but nobody proved
    # anything: `core.hijack_urls` carries the hijacker's own auth_time.
    if getattr(request, "_hijack_flow", False):
        return
    if request is not None and getattr(request, "session", None) is not None:
        request.session["auth_time"] = int(time.time())
