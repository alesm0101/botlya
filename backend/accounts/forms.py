from django import forms
from django.contrib.auth.forms import AdminUserCreationForm

from .models import User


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
        # Same normalization as `User.save()`, so the duplicate check below
        # compares against what would actually be stored.
        email = self.cleaned_data["email"].strip().lower()
        # `__iexact` also catches legacy mixed-case rows, and surfaces a
        # field error instead of the DB unique constraint.
        if User.objects.filter(email__iexact=email).exists():
            raise forms.ValidationError("A user with that email already exists.")
        return email
