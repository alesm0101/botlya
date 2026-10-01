"""Email identity helpers shared by the admin forms.

`User.email` is the auth identifier, but allauth also keeps its own
`EmailAddress` rows (verification state, Google SSO matching). These helpers
keep both in agreement for code paths that set an email directly (Django
admin) instead of going through the invite / email-change flows.
"""
import unicodedata

from allauth.account.models import EmailAddress
from django.core.exceptions import ValidationError
from django.db.models.functions import Lower
from django.utils.translation import gettext_lazy as _

from .models import User


def normalize_email(value: str) -> str:
    """NFKC-fold, strip and lowercase an email; reject non-ASCII addresses.

    NFKC folds compatibility characters into ASCII. In form flows it only
    matters for the domain: Django's EmailValidator already rejects a
    non-ASCII local part before `clean_email` runs, but accepts an
    IDNA-valid domain such as fullwidth `ｅｘａｍｐｌｅ.com`, which folds to
    `example.com`. Anything still non-ASCII afterwards is rejected:
    internationalized addresses enable homoglyph look-alikes (`exаmple.com`
    with a Cyrillic "а") and none of our flows need them. ASCII-only also
    keeps Python's `.lower()` and Postgres `LOWER()` in agreement for the
    case-insensitive unique constraint.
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
    # `Lower()` (not `__iexact`, which compiles to UPPER on Postgres) so the
    # lookup can use the `accounts_user_email_ci_unique` index. allauth
    # stores EmailAddress.email lowercased, so a plain match there uses the
    # column's own index.
    users = User.objects.annotate(email_lower=Lower("email")).filter(email_lower=email.lower())
    addresses = EmailAddress.objects.filter(email=email.lower(), verified=True)
    if exclude_user is not None:
        users = users.exclude(pk=exclude_user.pk)
        addresses = addresses.exclude(user=exclude_user)
    return users.exists() or addresses.exists()


def sync_primary_email_address(user: User, *, verified: bool = True) -> None:
    """Leave `user` with exactly one allauth `EmailAddress`: `user.email`,
    primary, and verified unless `verified=False` (an address nobody has
    proven control of yet, e.g. a user created by plain staff).

    Same end state as `accept_invite` and the SPA email-change confirm flow.
    Without a verified row, allauth's email-authentication auto-connect
    (`SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT`) wipes the user's
    password on their first Google login.
    """
    EmailAddress.objects.filter(user=user).exclude(email__iexact=user.email).delete()
    release_pending_claims(user.email, owner=user)
    address = EmailAddress.objects.filter(user=user).first()
    if address is None:
        EmailAddress.objects.create(user=user, email=user.email, verified=verified, primary=True)
        return
    address.email = user.email
    address.verified = verified
    address.primary = True
    address.save(update_fields=["email", "verified", "primary"])


def mark_primary_email_verified(user: User) -> None:
    """Mark `user.email` as the verified primary allauth `EmailAddress`
    without touching other rows (e.g. a pending email change).

    Used after a proof of inbox control (password reset link). No-op when
    another user already holds this address verified — allauth allows only
    one verified owner per address.
    """
    if email_in_use(user.email, exclude_user=user):
        return
    release_pending_claims(user.email, owner=user)
    EmailAddress.objects.filter(user=user, primary=True).exclude(email__iexact=user.email).update(primary=False)
    address = EmailAddress.objects.filter(user=user, email__iexact=user.email).first()
    if address is None:
        EmailAddress.objects.create(user=user, email=user.email, verified=True, primary=True)
        return
    address.verified = True
    address.primary = True
    address.save(update_fields=["verified", "primary"])


def release_pending_claims(email: str, *, owner: User) -> int:
    """Delete other users' *unverified* EmailAddress rows for `email` once it
    belongs to `owner` (account created / invite accepted). A pending email
    change parked on someone else's account must not linger: allauth could
    otherwise resolve logins for this address to that account."""
    deleted, _ = (
        EmailAddress.objects.filter(email=email.lower(), verified=False)
        .exclude(user=owner)
        .delete()
    )
    return deleted


def revoke_identity_links(user, *, keep_session_key=None):
    """After an email change (admin edit or SPA confirmation): delete the
    user's Google links (they'd keep logging in as this user) and end all
    their sessions except `keep_session_key` (the session making the
    change). Returns counts for the audit row."""
    from allauth.socialaccount.models import SocialAccount
    from django.contrib.sessions.models import Session

    from user_sessions.models import UserSession

    social, _ = SocialAccount.objects.filter(user=user).delete()
    sessions = UserSession.objects.filter(user=user).exclude(session_key=keep_session_key or "")
    keys = list(sessions.values_list("session_key", flat=True))
    Session.objects.filter(session_key__in=keys).delete()
    sessions.delete()
    return {"social_accounts": social, "sessions": len(keys)}
