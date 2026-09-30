"""Email identity helpers shared by the admin forms.

`User.email` is the auth identifier, but allauth also keeps its own
`EmailAddress` rows (verification state, Google SSO matching). These helpers
keep both in agreement for code paths that set an email directly (Django
admin) instead of going through the invite / email-change flows.
"""
import unicodedata

from allauth.account.models import EmailAddress
from django.core.exceptions import ValidationError
from django.utils.translation import gettext_lazy as _

from .models import User


def normalize_email(value: str) -> str:
    """NFKC-fold, strip and lowercase an email; reject non-ASCII addresses.

    NFKC folds compatibility characters (e.g. fullwidth letters) into ASCII.
    Anything still non-ASCII afterwards is rejected: internationalized
    domains/mailboxes enable homoglyph look-alikes (`exаmple.com` with a
    Cyrillic "а") and none of our flows need them.
    """
    email = unicodedata.normalize("NFKC", value).strip().lower()
    if not email.isascii():
        raise ValidationError(
            _("Email addresses may only contain ASCII characters."), code="non_ascii"
        )
    return email


def email_in_use(email: str, *, exclude_user: User | None = None) -> bool:
    """True if `email` belongs to another user, either as `User.email` or as
    one of their verified allauth `EmailAddress` rows (case-insensitive).

    Mirrors the check in `request_email_change_view`: a verified
    `EmailAddress` is what allauth uses to match Google SSO logins, so
    reusing it on a second account would route that login to the wrong user.
    """
    users = User.objects.filter(email__iexact=email)
    addresses = EmailAddress.objects.filter(email__iexact=email, verified=True)
    if exclude_user is not None:
        users = users.exclude(pk=exclude_user.pk)
        addresses = addresses.exclude(user=exclude_user)
    return users.exists() or addresses.exists()


def sync_primary_email_address(user: User) -> None:
    """Leave `user` with exactly one allauth `EmailAddress`: `user.email`,
    verified and primary.

    Same end state as `accept_invite` and the SPA email-change confirm flow.
    Without a verified row, allauth's email-authentication auto-connect
    (`SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT`) wipes the user's
    password on their first Google login.
    """
    EmailAddress.objects.filter(user=user).exclude(email__iexact=user.email).delete()
    address = EmailAddress.objects.filter(user=user).first()
    if address is None:
        EmailAddress.objects.create(user=user, email=user.email, verified=True, primary=True)
        return
    address.email = user.email
    address.verified = True
    address.primary = True
    address.save(update_fields=["email", "verified", "primary"])
