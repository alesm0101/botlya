from django.conf import settings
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
