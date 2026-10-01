"""django-hijack URLs with an extra gate on acquire.

`HIJACK_PERMISSION_CHECK` (core.hijack.can_hijack) only receives the two
users, so it can check that the hijacker *has* a confirmed TOTP device but
not that *this session* passed it. With STAFF_REQUIRE_2FA the acquire view
additionally requires an OTP-verified session (django-otp `is_verified()`,
set by the SPA's OTP login and the OTP admin login).
"""
from django.conf import settings
from django.http import HttpResponseForbidden
from django.urls import path
from hijack import views

app_name = "hijack"


def _require_verified_session(view):
    def guarded(request, *args, **kwargs):
        if settings.STAFF_REQUIRE_2FA:
            is_verified = getattr(request.user, "is_verified", None)
            if not (callable(is_verified) and is_verified()):
                return HttpResponseForbidden(
                    "This session hasn't passed two-factor authentication (for example, 2FA was "
                    "set up after logging in). Log out and log in again with your 2FA code to "
                    "impersonate users."
                )
        return view(request, *args, **kwargs)

    return guarded


urlpatterns = [
    path("acquire/", _require_verified_session(views.AcquireUserView.as_view()), name="acquire"),
    path("release/", views.ReleaseUserView.as_view(), name="release"),
]
