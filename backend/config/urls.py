from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("api.urls")),
    path("accounts/", include("allauth.urls")),
    # django-hijack: /hijack/acquire/ + /hijack/release/ for staff impersonation.
    path("hijack/", include("hijack.urls")),
]
