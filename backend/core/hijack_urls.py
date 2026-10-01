"""django-hijack URLs wrapped to keep the staff session's second factor.

`HIJACK_PERMISSION_CHECK` (core.hijack.can_hijack) only receives the two
users, so it can check that the hijacker *has* a confirmed TOTP device but
not that *this session* passed it. With STAFF_REQUIRE_2FA the acquire view
additionally requires an OTP-verified session (django-otp `is_verified()`,
set by the SPA's OTP login and the OTP admin login).

Acquire and release both call `login()`, which flushes the session when the
user changes: the staff member's OTP verification and `auth_time` would be
lost on release (back to the admin login, no further hijacks). The wrappers
carry them across, and mark the request so these logins don't count as a
fresh authentication (`user_sessions.signals.stamp_auth_time`).
"""
from django.conf import settings
from django.http import HttpResponseForbidden
from django.urls import path
from hijack import views

app_name = "hijack"

HIJACKER_OTP_DEVICE = "hijacker_otp_device"
HIJACKER_AUTH_TIME = "hijacker_auth_time"


def _acquire(view):
    def guarded(request, *args, **kwargs):
        device = getattr(request.user, "otp_device", None)
        if settings.STAFF_REQUIRE_2FA:
            is_verified = getattr(request.user, "is_verified", None)
            if not (callable(is_verified) and is_verified()):
                return HttpResponseForbidden(
                    "This session hasn't passed two-factor authentication (for example, 2FA was "
                    "set up after logging in). Log out and log in again with your 2FA code to "
                    "impersonate users."
                )
        auth_time = getattr(request, "session", {}).get("auth_time")
        request._hijack_flow = True
        response = view(request, *args, **kwargs)
        if request.session.get("hijack_history"):
            request.session[HIJACKER_OTP_DEVICE] = device.persistent_id if device is not None else None
            request.session[HIJACKER_AUTH_TIME] = auth_time
        return response

    return guarded


def _release(view):
    def guarded(request, *args, **kwargs):
        device_id = request.session.get(HIJACKER_OTP_DEVICE)
        auth_time = request.session.get(HIJACKER_AUTH_TIME)
        request._hijack_flow = True
        response = view(request, *args, **kwargs)
        if not request.user.is_authenticated or request.session.get("hijack_history"):
            return response
        if device_id:
            from django_otp import login as otp_login
            from django_otp.models import Device

            device = Device.from_persistent_id(device_id)
            if device is not None and device.user_id == request.user.pk and device.confirmed:
                otp_login(request, device)
        if auth_time is not None:
            request.session["auth_time"] = auth_time
        request.session.pop(HIJACKER_OTP_DEVICE, None)
        request.session.pop(HIJACKER_AUTH_TIME, None)
        return response

    return guarded


urlpatterns = [
    path("acquire/", _acquire(views.AcquireUserView.as_view()), name="acquire"),
    path("release/", _release(views.ReleaseUserView.as_view()), name="release"),
]
