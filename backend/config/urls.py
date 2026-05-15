from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    # `DJANGO_ADMIN_URL` is read from env so prod can move the admin off
    # the predictable `/admin/` slug. Defaults to `admin/` for dev.
    path(settings.DJANGO_ADMIN_URL, admin.site.urls),
    path("api/", include("api.urls")),
    path("accounts/", include("allauth.urls")),
    # django-hijack: /hijack/acquire/ + /hijack/release/ for staff impersonation.
    path("hijack/", include("hijack.urls")),
]

if settings.DEBUG:
    # Dev-only: serve uploaded files at MEDIA_URL. Production fronts /media
    # via nginx or similar, so this block is intentionally gated by DEBUG.
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
