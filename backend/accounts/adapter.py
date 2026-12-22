
from allauth.account.adapter import DefaultAccountAdapter
from allauth.exceptions import ImmediateHttpResponse
from allauth.socialaccount.adapter import DefaultSocialAccountAdapter
from django.shortcuts import redirect
from django.utils import translation

from core.frontend import frontend_url
from core.hijack import is_hijacked


class BotlyaAccountAdapter(DefaultAccountAdapter):
    """Custom account adapter.

    - Routes email confirmation links to the SPA (`/confirm-email/<key>`)
      instead of allauth's server-side HTML view. The same template + URL
      shape is reused when public signup verification ships later — see
      docs/ARCHITECTURE.md "Email verification".
    - Renders its mails in the recipient's language (core.mail.email_language).
    """

    def is_open_for_signup(self, request):
        # Invite-only product: accounts are created by accepting an invite
        # (team.views.accept_invite) or by an admin — never by self-signup.
        return False

    def get_email_confirmation_url(self, request, emailconfirmation):
        return frontend_url(f"/confirm-email/{emailconfirmation.key}")

    def send_mail(self, template_prefix, email, context):
        """allauth mails (email-change confirmation) in the account owner's
        language, like the rest of the transactional mail."""
        from core.mail import email_language

        user = context.get("user")
        request = getattr(self, "request", None)
        if user is None and request is not None:
            user = getattr(request, "user", None)
        # The request's browser only counts when it is the recipient's own.
        own_request = request if user is not None and getattr(request, "user", None) == user else None
        with translation.override(email_language(user=user, request=own_request)):
            super().send_mail(template_prefix, email, context)


class BotlyaSocialAccountAdapter(DefaultSocialAccountAdapter):
    """
    Custom Allauth adapter.

    - Prevents Google OAuth from overwriting existing user data (username,
      password) when linking accounts.
    - Restricts social signup to users that already exist in the system. A
      visitor logging in via Google with an unknown email is bounced back to
      the SPA login with `?error=not_invited` instead of being silently
      auto-provisioned. Pairs with `SOCIALACCOUNT_AUTO_SIGNUP=False` in
      settings.
    """

    def populate_user(self, request, sociallogin, data):
        user = super().populate_user(request, sociallogin, data)

        # If linking to an existing user, don't overwrite their fields
        if sociallogin.is_existing:
            return sociallogin.user

        return user

    def save_user(self, request, sociallogin, form=None):
        user = sociallogin.user
        is_new = not user.pk

        user = super().save_user(request, sociallogin, form)

        # For existing users, never clear their password
        if not is_new and not user.has_usable_password():
            # This shouldn't happen with our config, but safety net
            pass

        return user

    def is_open_for_signup(self, request, sociallogin):
        """Allow new-User creation only when the email matches an existing
        User (account-link path) or, in the future, a pending Invite.
        """
        # Local import keeps the adapter loadable when accounts.User isn't
        # ready yet (e.g. during early migrations).
        from accounts.models import User

        email = (getattr(sociallogin.user, "email", "") or "").lower()
        if not email:
            return False
        if User.objects.filter(email__iexact=email).exists():
            return True
        # Future (depends on team-management ticket 86c9dh1wt):
        # from accounts.models import Invite
        # if Invite.objects.filter(email__iexact=email, status="pending").exists():
        #     return True
        return False

    def pre_social_login(self, request, sociallogin):
        """Gatekeeper for every Google OAuth completion.

        1. Login only: allauth also supports `?process=connect` (attach a
           Google account to the *current* session's user). That is an
           identity change — from an impersonated session it would give the
           impersonator a permanent login — so it is never allowed, and no
           social flow runs from a hijacked session.
        2. Target user: an existing SocialAccount link wins (that's the user
           allauth will log in), else the user owning the Google email. No
           email / unknown email → SPA `/login?error=not_invited` (instead of
           allauth's plain-HTML "Signup closed" page).
        3. 2FA gate on that target user: if they have 2FA, OR their tenant
           forces it and they haven't enrolled, redirect to the SPA's OTP /
           forced-setup step. Otherwise the social login would bypass the
           gate that lives in views_auth.login_view.
        """
        from accounts.models import User
        from api import views_2fa

        if is_hijacked(request):
            raise ImmediateHttpResponse(redirect(frontend_url("/login?error=social_hijacked")))
        process = (getattr(sociallogin, "state", None) or {}).get("process", "login")
        if process != "login":
            raise ImmediateHttpResponse(redirect(frontend_url("/login?error=social_error")))

        email = (getattr(sociallogin.user, "email", "") or "").lower()
        if sociallogin.is_existing:
            user = sociallogin.user
            matched_email = getattr(sociallogin, "_did_authenticate_by_email", None)
            # allauth resolved the account by email: accept it only if that is
            # the user's primary login email. Otherwise an attacker could park
            # an unverified/secondary EmailAddress with the victim's email on
            # their own account and have the victim's Google auto-connect to it.
            if matched_email and matched_email.lower() != (user.email or "").lower():
                raise ImmediateHttpResponse(redirect(frontend_url("/login?error=not_invited")))
        else:
            known = User.objects.filter(email__iexact=email).exists() if email else False
            # A known email that allauth did NOT match means Google didn't
            # verify it (allauth only authenticates by verified emails); it
            # would otherwise end on allauth's HTML "signup closed" page.
            code = "social_unverified" if known else "not_invited"
            raise ImmediateHttpResponse(redirect(frontend_url(f"/login?error={code}")))

        if not user.is_active:
            raise ImmediateHttpResponse(redirect(frontend_url("/login?error=inactive")))

        # 2FA gate: prevent allauth from completing the login.
        if views_2fa._user_has_confirmed_2fa(user):
            token = views_2fa.generate_otp_token(user)
            url = frontend_url(f"/login#otp_token={token}")
            raise ImmediateHttpResponse(redirect(url))
        if views_2fa._user_must_setup_2fa(user):
            token = views_2fa.generate_setup_token(user)
            url = frontend_url(f"/login#setup_token={token}")
            raise ImmediateHttpResponse(redirect(url))

    def can_authenticate_by_email(self, login, email):
        """Only authenticate by an email that is some user's primary login
        email — never by a secondary / pending EmailAddress row."""
        from accounts.models import User

        return User.objects.filter(email__iexact=email).exists()

    def on_authentication_error(self, request, provider, error=None, exception=None, extra_context=None):
        """Any OAuth failure (cancel, state mismatch, token exchange, provider
        error) returns to the SPA login instead of allauth's HTML error page."""
        from allauth.socialaccount.providers.base.constants import AuthError

        code = "social_cancelled" if error == AuthError.CANCELLED else "social_error"
        raise ImmediateHttpResponse(redirect(frontend_url(f"/login?error={code}")))

    def get_connect_redirect_url(self, request, socialaccount):
        # Connecting is refused in pre_social_login; never point at the
        # (unmounted) allauth connections page.
        return frontend_url("/profile")
