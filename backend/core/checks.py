from django.conf import settings
from django.core.checks import Warning, register


@register(deploy=True)
def frontend_url_uses_https(app_configs, **kwargs):
    """`FRONTEND_URL` builds password-reset, invite and email-confirmation
    links that carry single-use tokens; over plain http they travel in
    cleartext. Runs with `manage.py check --deploy`."""
    if settings.DEBUG or settings.FRONTEND_URL.startswith("https://"):
        return []
    return [
        Warning(
            "FRONTEND_URL does not use https.",
            hint="Emailed links carry reset/invite tokens; set FRONTEND_URL to an https:// URL in production.",
            id="core.W001",
        )
    ]
