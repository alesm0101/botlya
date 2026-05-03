"""Wire django-hijack's start/end signals to `core.AuditLog` so every
impersonation event leaves a permanent record attributed to the hijacker
(NOT to the impersonated user — `request.user` during a hijacked session
is the target, but here we deliberately log under the staff hijacker for
accountability).
"""
from django.dispatch import receiver
from hijack.signals import hijack_ended, hijack_started

from .audit import log_action


def _log(*, action, hijacker, hijacked, request):
    log_action(
        user=hijacker,
        action=action,
        instance=hijacked,
        metadata={
            "hijacked_user_id": str(hijacked.pk),
            "hijacked_email": getattr(hijacked, "email", "") or "",
            "remote_addr": (request.META.get("REMOTE_ADDR") or "") if request else "",
        },
    )


@receiver(hijack_started)
def _on_hijack_started(sender, hijacker, hijacked, request, **kwargs):
    _log(action="hijack_started", hijacker=hijacker, hijacked=hijacked, request=request)


@receiver(hijack_ended)
def _on_hijack_ended(sender, hijacker, hijacked, request, **kwargs):
    _log(action="hijack_ended", hijacker=hijacker, hijacked=hijacked, request=request)
