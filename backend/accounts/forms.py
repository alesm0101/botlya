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
