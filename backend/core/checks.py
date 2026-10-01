from urllib.parse import urlsplit

from django.conf import settings
from django.core.checks import Error, Warning, register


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
