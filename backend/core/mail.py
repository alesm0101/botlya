import logging
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger(__name__)

# Bounded pool: a stalled SMTP server can't spawn unbounded threads. Each
# send is also bounded by EMAIL_TIMEOUT. Mails still queued when the worker
# process exits are lost (no retry) — acceptable for transactional notices
# until a real task queue exists.
_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="mail")

_SYNC_BACKENDS = {"django.core.mail.backends.locmem.EmailBackend"}


def send_mail_quietly(*, subject, message, recipient_list):
    """Send a plain-text email without blocking the request or failing it.

    With `EMAIL_SEND_ASYNC` (default on) the SMTP round-trip runs on a small
    background pool, so the response time doesn't depend on whether a mail
    was sent — e.g. forgot-password can't be used as an account-existence
    oracle by timing — and SMTP latency doesn't tie up the worker. Failures
    are logged, never raised: a mail outage must not turn into a 500 (which
    would itself leak which branch ran). The in-memory test backend always
    sends synchronously so tests can read `mail.outbox`.
    """

    def _send():
        try:
            send_mail(
                subject=subject, message=message, from_email=None,
                recipient_list=recipient_list,
            )
        except Exception:
            logger.exception("Failed to send email %r", subject)

    if settings.EMAIL_SEND_ASYNC and settings.EMAIL_BACKEND not in _SYNC_BACKENDS:
        _executor.submit(_send)
    else:
        _send()
