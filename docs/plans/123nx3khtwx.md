# Plan: Django admin — Add user form asks for email instead of username

**Task ID:** 123nx3khtwx
**Branch:** 123nx3khtwx/admin-add-user-email
**Status:** IMPLEMENTED

## Summary

`accounts.User` switched to `USERNAME_FIELD = "email"` in 86c9m4egd, but the
admin was left on Django's stock creation form: `UserAdmin.add_form` is
`AdminUserCreationForm` (`Meta.fields = ("username",)`) and `add_fieldsets`
extends `BaseUserAdmin.add_fieldsets` (`username, usable_password, password1,
password2`). The "Add user" page therefore has no email field. Admins type the
email into Username, `User.save()` injects `placeholder-<hex>@test.invalid`,
and the new user can't log in to the SPA.

Fix: a project-specific admin creation form keyed on `email`, and admin
fieldsets/ordering aligned with email-as-identifier.

## Steps

1. **`accounts/forms.py` (new)** — `UserAdminCreationForm(AdminUserCreationForm)`:
   - `Meta(AdminUserCreationForm.Meta)`: `model = User`, `fields = ("email",
     "first_name", "last_name")` (drops the inherited
     `field_classes = {"username": UsernameField}`). First/last name are
     optional (model has `blank=True`); asked at creation so a new user is
     complete without a second edit.
   - `clean_email()`: `strip().lower()` (same normalization as `User.save()`),
     then reject if `User.objects.filter(email__iexact=email).exists()` with a
     field error ("A user with that email already exists.") — a clean form
     error instead of relying on the DB unique constraint (IntegrityError /
     generic unique message). `__iexact` also covers legacy mixed-case rows.
   - Keeps everything else from `AdminUserCreationForm`: `usable_password`
     toggle, password1/password2, password validators, autofocus on
     `USERNAME_FIELD` (now email).
2. **`accounts/admin.py`**:
   - `add_form = UserAdminCreationForm`.
   - `add_fieldsets`: `(None, {"classes": ("wide",), "fields": ("email",
     "first_name", "last_name", "usable_password", "password1", "password2")})` + the existing
     "Workspace" section (`active_workspace`). Built explicitly instead of
     `BaseUserAdmin.add_fieldsets + ...` so Django's `username` can't leak back.
   - `fieldsets` (change form): move `email` into the first section next to
     `password` (it's the login identifier) and keep `username` in
     "Personal info" as the optional display handle. Built explicitly for the
     same reason.
   - `ordering = ("email",)` (Django's default `("username",)` sorts by an
     optional, mostly-empty field).
3. **Tests — `accounts/tests/test_admin.py` (new)**:
   - Form: exposes `email`, `first_name`, `last_name`, not `username`; email
     required, names optional.
   - Form: normalizes `"  Alex@Example.COM "` → `alex@example.com`.
   - Form: rejects a duplicate email differing only in case.
   - Admin add view (logged in as superuser, `client.post` to
     `admin:accounts_user_add`): creates the user with the real email (no
     `@test.invalid` placeholder), first/last name saved, password usable and
     correct.
   - Admin add view GET renders an `email` input and no `username` input.
   - Change view still renders `username` (editable display handle).
4. **Validate** — `docker compose exec backend python manage.py test`.

## Files to create/modify

- `backend/accounts/forms.py` — new `UserAdminCreationForm`.
- `backend/accounts/admin.py` — `add_form`, explicit `add_fieldsets` / `fieldsets`, `ordering`.
- `backend/accounts/tests/test_admin.py` — new tests.
- `docs/plans/123nx3khtwx.md` — this plan.

## Dependencies

- None.

## Out of scope

- Fixing already-created users with placeholder emails (being done manually in
  the admin change form).
- SPA / allauth flows (they already send email).
- `createsuperuser` (already prompts for email via `USERNAME_FIELD`).
- No model or migration changes.

## Risks / Considerations

- The admin URL is configurable (`DJANGO_ADMIN_URL`); tests use
  `reverse("admin:accounts_user_add")`, not a hardcoded path.
- django-axes wraps authentication; tests log in with `client.force_login` to
  avoid axes/request coupling.
- `AdminUserCreationForm` is Django's documented extension point; subclassing
  (not copying) keeps password validation and the "usable password" toggle in
  sync with future Django upgrades.
