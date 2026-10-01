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
