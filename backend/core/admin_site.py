def configure_admin_site(site, *, require_2fa):
    """Switch the Django admin to django-otp's OTPAdminSite when 2FA is
    required: login then asks for a TOTP code and every admin view requires
    a session verified with a confirmed device. The admin is where identity
    and ownership are managed (superusers only), so a stolen password alone
    must not be enough."""
    if require_2fa:
        from django_otp.admin import OTPAdminSite

        site.__class__ = OTPAdminSite
    return site
