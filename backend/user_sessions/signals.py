from django.conf import settings
from django.contrib.auth.signals import user_logged_in, user_logged_out
from django.dispatch import receiver

from .models import UserSession


def _client_ip(request):
    if request is None:
        return None
    if getattr(settings, "TRUST_X_FORWARDED_FOR", True):
        xff = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if xff:
            return xff.split(",")[0].strip() or None
    return request.META.get("REMOTE_ADDR") or None


def _is_hijack(request):
    """True if the current session was created during a django-hijack acquire.

    `hijack_history` is a list of original-user pks pushed by
    `hijack.helpers.login_user(...)` when staff impersonates someone. Reading
    it at user_logged_in time tells us this row reflects an impersonation,
    not a real login by the target user, so we can hide it from /profile.
    """
    if request is None or getattr(request, "session", None) is None:
        return False
    return bool(request.session.get("hijack_history"))


@receiver(user_logged_in)
def on_user_logged_in(sender, request, user, **kwargs):
    """Create a UserSession row whenever a successful login attaches the
    user to a session. Idempotent on the (session_key) unique constraint —
    if a row already exists for this key (rare, but possible if signals
    fire twice during hijack acquire/release), we update its metadata."""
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
    is_hijack = _is_hijack(request)

    UserSession.objects.update_or_create(
        session_key=session_key,
        defaults={
            "user": user,
            "user_agent": user_agent,
            "ip_address": ip,
            "is_hijack": is_hijack,
        },
    )


@receiver(user_logged_out)
def on_user_logged_out(sender, request, user, **kwargs):
    if request is None or not getattr(request, "session", None):
        return
    session_key = request.session.session_key
    if session_key:
        UserSession.objects.filter(session_key=session_key).delete()
