from django import forms
from django.contrib.auth.forms import AdminUserCreationForm, UserChangeForm
from django.utils.translation import gettext_lazy as _

from .emails import email_in_use, normalize_email
from .models import User

EMAIL_TAKEN = _("A user with that email already exists.")


class UserAdminCreationForm(AdminUserCreationForm):
    """Admin "Add user" form keyed on email, the auth identifier
    (`USERNAME_FIELD = "email"`).

    Django's stock `AdminUserCreationForm` is built for `username`, so the
    admin add page had no email field: admins typed the email into Username
    and `User.save()` injected a `@test.invalid` placeholder, leaving the
    user unable to log in. Subclassing (instead of copying) keeps Django's
    password validation and "usable password" toggle.
    """

    class Meta(AdminUserCreationForm.Meta):
        model = User
        fields = ("email", "first_name", "last_name")
        field_classes = {}

    def clean_email(self):
        email = normalize_email(self.cleaned_data["email"])
        if email_in_use(email):
            raise forms.ValidationError(EMAIL_TAKEN, code="duplicate")
        return email


class UserAdminChangeForm(UserChangeForm):
    """Admin change form with the same email rules as the add form.

    The stock `UserChangeForm` only runs the model's exact-match unique
    check, so changing an email to a case variant of another user's email
    passed validation and then hit the DB constraint (500) once
    `User.save()` lowercased it.
    """

    class Meta(UserChangeForm.Meta):
        model = User
        fields = "__all__"
        # Drop the stock `UsernameField` (NFKC username normalization for an
        # auth identifier); here `username` is only a display handle.
        field_classes = {}

    def clean_email(self):
        email = normalize_email(self.cleaned_data["email"])
        if email_in_use(email, exclude_user=self.instance):
            raise forms.ValidationError(EMAIL_TAKEN, code="duplicate")
        return email


class StaffUserCreationForm(UserAdminCreationForm):
    """Add-user form for plain staff (not superusers).

    Staff may create users but not set identity: no password field (the
    account is created with an unusable password) and the email is stored
    unverified. The person activates the account with "Forgot password",
    which proves control of the inbox. This prevents a pre-takeover where
    staff creates an account for someone else's email with a password they
    know (see docs/ARCHITECTURE.md, "Staff vs superuser").
    """

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        for name in ("usable_password", "password1", "password2"):
            self.fields.pop(name, None)

    def validate_passwords(self, *args, **kwargs):
        pass

    def validate_password_for_user(self, *args, **kwargs):
        pass

    def save(self, commit=True):
        user = forms.ModelForm.save(self, commit=False)
        user.set_unusable_password()
        if commit:
            user.save()
            if hasattr(self, "save_m2m"):
                self.save_m2m()
        return user
