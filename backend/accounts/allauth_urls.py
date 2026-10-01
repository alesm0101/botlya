"""The only allauth routes the project exposes: Google login + callback.

`include("allauth.urls")` used to mount allauth's full HTML account UI
(/accounts/login/, /signup/, /email/, /password/set/, /3rdparty/, ...).
Those pages bypass the SPA's rules: login without the 2FA gate, public
signup, adding emails / setting passwords / connecting Google accounts from
an impersonated session. Authentication lives in the SPA + /api/auth/; here
we keep the OAuth endpoints and turn the URL names allauth may reverse
internally into redirects to the SPA login page.
"""
from allauth.socialaccount.providers.google.provider import GoogleProvider
from allauth.socialaccount.providers.oauth2.urls import default_urlpatterns
from django.shortcuts import redirect
from django.urls import path

from core.frontend import frontend_url


def _to_spa_login(error=None):
    def view(request, *args, **kwargs):
        return redirect(frontend_url("/login" + (f"?error={error}" if error else "")))

    return view


urlpatterns = [
    # /accounts/google/login/ and /accounts/google/login/callback/
    *default_urlpatterns(GoogleProvider),
    # Names allauth's social flow can reverse. None renders an allauth page.
    path("login/", _to_spa_login(), name="account_login"),
    path("signup/", _to_spa_login("not_invited"), name="account_signup"),
    path("inactive/", _to_spa_login("inactive"), name="account_inactive"),
    path("social/login/cancelled/", _to_spa_login("social_cancelled"), name="socialaccount_login_cancelled"),
    path("social/login/error/", _to_spa_login("social_error"), name="socialaccount_login_error"),
    path("social/signup/", _to_spa_login("not_invited"), name="socialaccount_signup"),
]
