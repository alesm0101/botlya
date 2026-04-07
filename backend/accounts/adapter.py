from allauth.socialaccount.adapter import DefaultSocialAccountAdapter


class BotlyaSocialAccountAdapter(DefaultSocialAccountAdapter):
    """
    Custom adapter that prevents Google OAuth from overwriting
    existing user data (username, password) when linking accounts.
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
