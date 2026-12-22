import logging
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.core.mail import send_mail
from django.template.loader import render_to_string
from django.utils import translation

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


DEFAULT_EMAIL_LANGUAGE = "en"


def _supported_language(code) -> str | None:
    """`es-ES` / `es_MX` / `ES` → `es`, when it is one of `LANGUAGES`."""
    base = str(code or "").strip().lower().replace("_", "-").split("-")[0]
    return base if base in {lang for lang, _name in settings.LANGUAGES} else None


def email_language(*, user=None, request=None) -> str:
    """Language for an email, with the SPA's rule (frontend/src/i18n):

    1. the recipient's saved UI language (`user.ui_locale`);
    2. else the browser's first language (`Accept-Language` of the request
       that triggered the email) — the SPA uses `navigator.language`, not
       the full preference list;
    3. else English.

    Pass `request` only when the recipient is the person making it (e.g.
    forgot-password), never for mail to someone else.
    """
    lang = _supported_language(getattr(user, "ui_locale", None))
    if lang:
        return lang
    if request is not None:
        header = request.META.get("HTTP_ACCEPT_LANGUAGE", "")
        lang = _supported_language(header.split(",")[0].split(";")[0])
        if lang:
            return lang
    return DEFAULT_EMAIL_LANGUAGE


def render_email(name, context, *, language) -> tuple[str, str]:
    """Render `templates/emails/<name>_subject.txt` and `_message.txt` in
    `language`. Render in the request thread: the translation is
    thread-local and `send_mail_quietly` may send from a pool thread."""
    with translation.override(language):
        subject = render_to_string(f"emails/{name}_subject.txt", context)
        body = render_to_string(f"emails/{name}_message.txt", context)
    return " ".join(subject.split()), body.strip() + "\n"
