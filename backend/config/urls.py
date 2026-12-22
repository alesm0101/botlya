from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path

from core.admin_site import configure_admin_site

configure_admin_site(admin.site, require_2fa=settings.ADMIN_REQUIRE_2FA)

urlpatterns = [
    # `DJANGO_ADMIN_URL` is read from env so prod can move the admin off
    # the predictable `/admin/` slug. Defaults to `admin/` for dev.
    path(settings.DJANGO_ADMIN_URL, admin.site.urls),
    path("api/", include("api.urls")),
    # Google OAuth only — allauth's HTML account pages are not exposed
    # (see accounts/allauth_urls.py).
    path("accounts/", include("accounts.allauth_urls")),
    # django-hijack: /hijack/acquire/ + /hijack/release/ for staff impersonation.
    # Acquire requires an OTP-verified session when STAFF_REQUIRE_2FA (core/hijack_urls.py).
    path("hijack/", include("core.hijack_urls")),
]

if settings.DEBUG:
    # Dev-only: serve uploaded files at MEDIA_URL. Production serves /media
    # from Caddy (deploy/caddy/Caddyfile), so this block is gated by DEBUG.
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
