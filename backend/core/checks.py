import re
from urllib.parse import urlsplit

from django.conf import settings
from django.core.checks import Error, Warning, register
from django.http.request import validate_host


@register()
def frontend_url_is_valid(app_configs, **kwargs):
    """`FRONTEND_URL` must be an absolute URL: it builds every emailed link
    and the default CSRF trusted origin."""
    parts = urlsplit(settings.FRONTEND_URL)
    if parts.scheme in ("http", "https") and parts.netloc:
        return []
    return [
        Error(
            "FRONTEND_URL must be an absolute http(s) URL, e.g. https://app.example.com",
            id="core.E001",
        )
    ]


@register(deploy=True)
def frontend_url_uses_https(app_configs, **kwargs):
    """Emailed links (password reset, invites, email confirmation) carry
    single-use tokens; over plain http they travel in cleartext. Runs with
    `manage.py check --deploy`."""
    if settings.DEBUG or settings.FRONTEND_URL.startswith("https://"):
        return []
    return [
        Error(
            "FRONTEND_URL does not use https.",
            hint="Emailed links carry reset/invite tokens; set FRONTEND_URL to an https:// URL in production.",
            id="core.E002",
        )
    ]


@register(deploy=True)
def proxy_settings_agree(app_configs, **kwargs):
    """DRF throttles key on `NUM_PROXIES` (DRF_NUM_PROXIES) while the app's
    own IP helpers read `TRUST_X_FORWARDED_FOR`. If they disagree, one of
    them keys every request on the proxy IP (a global bucket anyone can
    exhaust) or trusts a client-forged X-Forwarded-For."""
    num_proxies = settings.REST_FRAMEWORK.get("NUM_PROXIES") or 0
    trust_xff = getattr(settings, "TRUST_X_FORWARDED_FOR", False)
    if bool(num_proxies) == bool(trust_xff):
        return []
    return [
        Warning(
            "DRF_NUM_PROXIES and TRUST_X_FORWARDED_FOR disagree.",
            hint="Behind a proxy set both (DRF_NUM_PROXIES=<proxy count>, TRUST_X_FORWARDED_FOR=true); without one, set neither.",
            id="core.W002",
        )
    ]


@register()
def staff_2fa_requires_admin_2fa(app_configs, **kwargs):
    """`can_hijack` trusts that staff with a TOTP device always pass OTP at
    login. With STAFF_REQUIRE_2FA on but ADMIN_REQUIRE_2FA off, the Django
    admin login takes a password only — and grants a session that can
    hijack. Keep them together."""
    if getattr(settings, "STAFF_REQUIRE_2FA", False) and not getattr(settings, "ADMIN_REQUIRE_2FA", False):
        return [
            Error(
                "STAFF_REQUIRE_2FA is on but ADMIN_REQUIRE_2FA is off.",
                hint="The admin login would bypass the staff 2FA requirement (and allow hijack). Enable ADMIN_REQUIRE_2FA too.",
                id="core.E003",
            )
        ]
    return []


@register(deploy=True)
def shared_cache_in_production(app_configs, **kwargs):
    """Throttles, the reset-mail cap, activation-mail cap and the single-use
    2FA tokens all live in the cache. LocMem is per process: with several
    workers a leaked OTP/setup token could be replayed on another one."""
    backend = settings.CACHES.get("default", {}).get("BACKEND", "")
    if not settings.DEBUG and backend.endswith("LocMemCache"):
        return [
            Error(
                "The default cache is per-process memory (LocMemCache).",
                hint="Set CACHE_URL to a shared cache (redis://… or dbcache://django_cache).",
                id="core.E004",
            )
        ]
    return []


# Backends that never deliver mail: fine in dev/tests, silent data loss in prod.
NON_DELIVERING_EMAIL_BACKENDS = {
    "django.core.mail.backends.console.EmailBackend",
    "django.core.mail.backends.locmem.EmailBackend",
    "django.core.mail.backends.dummy.EmailBackend",
    "django.core.mail.backends.filebased.EmailBackend",
}


@register(deploy=True)
def email_backend_delivers_in_production(app_configs, **kwargs):
    """Password resets, invites, email confirmation and the staff 2FA
    activation link are all emailed. With the dev default (console) in
    production they'd only be printed to the logs, and `send_mail_quietly`
    never surfaces that — users would just never get the link."""
    if settings.DEBUG or settings.EMAIL_BACKEND not in NON_DELIVERING_EMAIL_BACKENDS:
        return []
    return [
        Error(
            f"EMAIL_BACKEND is {settings.EMAIL_BACKEND!r}, which does not deliver email.",
            hint="Set EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend and the EMAIL_HOST* variables (see .env.prod.example).",
            id="core.E005",
        )
    ]


# Caddy routes `/<DJANGO_ADMIN_URL>*` to Django and inserts the value into a
# path regex, so the slug must be a single plain segment.
ADMIN_SLUG_RE = re.compile(r"^[A-Za-z0-9_-]{12,}/$")


@register(deploy=True)
def admin_url_is_private(app_configs, **kwargs):
    """The admin sits on an unguessable slug in production (with 2FA behind
    it). The default `admin/` or the template placeholder means the login page
    is one guess away; a slug with other characters breaks the Caddy routes."""
    if settings.DEBUG:
        return []
    slug = settings.DJANGO_ADMIN_URL
    if slug == "admin/" or "change_me" in slug.lower() or not ADMIN_SLUG_RE.match(slug):
        return [
            Error(
                f"DJANGO_ADMIN_URL is {slug!r}: use a long random slug.",
                hint="12+ letters, digits, '-' or '_', ending with '/', e.g. staff-<20 random chars>/.",
                id="core.E006",
            )
        ]
    return []


@register(deploy=True)
def frontend_host_is_allowed(app_configs, **kwargs):
    """FRONTEND_URL, DJANGO_ALLOWED_HOSTS and Caddy's SITE_DOMAIN name the same
    host in a single-origin deploy. If FRONTEND_URL's host isn't allowed,
    every API call from the SPA is a 400."""
    if settings.DEBUG:
        return []
    host = urlsplit(settings.FRONTEND_URL).hostname or ""
    if host and not validate_host(host, settings.ALLOWED_HOSTS):
        return [
            Error(
                f"FRONTEND_URL host {host!r} is not in ALLOWED_HOSTS.",
                hint="Add it to DJANGO_ALLOWED_HOSTS (same value as SITE_DOMAIN).",
                id="core.E007",
            )
        ]
    return []
