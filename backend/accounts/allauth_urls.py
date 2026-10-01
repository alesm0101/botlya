"""The only allauth routes the project exposes: Google login + callback.

`include("allauth.urls")` used to mount allauth's full HTML account UI
(/accounts/login/, /signup/, /email/, /password/set/, /3rdparty/, ...).
Those pages bypass the SPA's rules: login without the 2FA gate, public
signup, adding emails / setting passwords / connecting Google accounts from
an impersonated session. Authentication lives in the SPA + /api/auth/; here
we keep the OAuth endpoints and turn the URL names allauth may reverse
internally into redirects to the SPA login page.
"""
from allauth.socialaccount.providers.google.views import oauth2_callback, oauth2_login
from django.shortcuts import redirect
from django.urls import path

from core.frontend import frontend_url
from core.hijack import is_hijacked


def _to_spa_login(error=None):
    def view(request, *args, **kwargs):
        return redirect(frontend_url("/login" + (f"?error={error}" if error else "")))

    return view


def _login_only(view):
    """Refuse at the very start what pre_social_login also refuses at the
    callback: `?process=connect` (attach Google to the current session) and
    any flow from an impersonated session — no round-trip to Google."""

    def guarded(request, *args, **kwargs):
        if is_hijacked(request):
            return redirect(frontend_url("/login?error=social_hijacked"))
        # allauth reads `process` from POST as well as GET.
        process = request.POST.get("process") or request.GET.get("process") or "login"
        if process != "login":
            return redirect(frontend_url("/login?error=social_error"))
        return view(request, *args, **kwargs)

    return guarded


urlpatterns = [
    path("google/login/", _login_only(oauth2_login), name="google_login"),
    path("google/login/callback/", oauth2_callback, name="google_callback"),
    # Names allauth's social flow can reverse. None renders an allauth page.
    path("login/", _to_spa_login(), name="account_login"),
    path("signup/", _to_spa_login("not_invited"), name="account_signup"),
    path("inactive/", _to_spa_login("inactive"), name="account_inactive"),
    path("social/login/cancelled/", _to_spa_login("social_cancelled"), name="socialaccount_login_cancelled"),
    path("social/login/error/", _to_spa_login("social_error"), name="socialaccount_login_error"),
    path("social/signup/", _to_spa_login("not_invited"), name="socialaccount_signup"),
]
