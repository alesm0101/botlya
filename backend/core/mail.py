import logging
import threading

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger(__name__)


def send_mail_quietly(*, subject, message, recipient_list):
    """Send a plain-text email without blocking the request or failing it.

    With `EMAIL_SEND_ASYNC` (default on) the SMTP round-trip runs in a
    daemon thread, so the response time doesn't depend on whether a mail was
    sent — e.g. forgot-password can't be used as an account-existence oracle
    by timing, and SMTP latency doesn't tie up the worker. Failures are
    logged, never raised: a mail outage must not turn into a 500 (which
    would itself leak which branch ran). Tests turn the setting off to read
    `mail.outbox` synchronously.
    """

    def _send():
        try:
            send_mail(
                subject=subject, message=message, from_email=None,
                recipient_list=recipient_list,
            )
        except Exception:
            logger.exception("Failed to send email %r", subject)

    if settings.EMAIL_SEND_ASYNC:
        threading.Thread(target=_send, daemon=True).start()
    else:
        _send()
