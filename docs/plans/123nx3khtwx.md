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

## Adversarial review fixes (approved by user: "arregla todo")

Findings from `/_adversarial-review` on PR #69, all fixed in this PR:

1. **High — no allauth `EmailAddress` for admin-created users.** With
   `SOCIALACCOUNT_EMAIL_AUTHENTICATION_AUTO_CONNECT=True`, allauth wipes the
   password on the first Google login when no verified `EmailAddress` exists.
   `UserAdmin.save_model` now calls `accounts.emails.sync_primary_email_address`
   on create and whenever the email changes: the user ends with exactly one
   `EmailAddress`, verified + primary (same end state as `accept_invite` and
   the SPA email-change confirm flow).
2. **High — change form 500 on case-only duplicate email.** New
   `UserAdminChangeForm(UserChangeForm)` with the same `clean_email` as the
   add form (excluding the edited user).
3. **Medium — duplicate check ignored `EmailAddress`.** Shared
   `accounts.emails.email_in_use()` checks `User.email` AND other users'
   verified `EmailAddress` rows (iexact), like `request_email_change_view`.
4. **Medium — race between `exists()` and `save()`.** DB-level
   `UniqueConstraint(Lower("email"))` on `User` (migration 0014). The form
   check stays for a friendly error; the constraint guarantees integrity.
5. **Medium — `active_workspace` without membership.** After inlines are
   saved (`save_related`), if the user can't access `active_workspace`
   (not staff, no `WorkspaceMembership`, not owner of its tenant) it is reset
   to `None` with an admin warning. One-step creation with an inline
   membership keeps working.
6. **Medium — admin mutations not audited.** `save_model` / `delete_model` /
   `delete_queryset` / `save_formset` write `core.AuditLog` rows
   (`metadata.source = "admin"`, `changed_fields` = field names only, never
   values) for User, TenantMembership and WorkspaceMembership.
7. **Medium — no end-to-end test.** Test: create in admin → `POST
   /api/auth/login/` succeeds.
8. **Low — email normalization.** NFKC + strip + lower; non-ASCII addresses
   rejected (homoglyph domains). Messages and fieldset titles via
   `gettext_lazy`.
9. **Low — test gaps.** usable_password=false, password mismatch, weak
   password, empty email, duplicate via the add view, exact error message.
10. **Pre-existing (security) — password reset URL with a valid token logged
    at INFO and hardcoded `http://localhost:5173`.** `forgot_password_view`
    now builds the URL from `settings.FRONTEND_URL` and logs only the user id.
11. **Pre-existing (frontend nits).** JSDoc on `AuthUser.username` (optional
    display handle, `""` when unset); `userDisplayName` trims `username`
    like `userInitials`.

12. **Follow-up (user request) — `PostSerializer.author_username` →
    `author_name`.** `username` is now an optional, usually empty display
    handle, so `author_username` returned `""` for most authors. Replaced by
    `author_name`: full name, else username, else `null` — never the email
    (posts can be public). No consumer existed (no FE, only
    `blog/llm-api.md`), and there is no production DB, so the contract change
    is free now. `PostViewSet` selects `author` to avoid an N+1.
13. **Follow-up (user request) — `createsuperuser` EmailAddress.**
    `UserManager.create_superuser` also calls `sync_primary_email_address`,
    so a superuser created from the CLI gets the same verified primary
    allauth `EmailAddress` as admin-created users. `create_user` is left
    alone: it backs 100+ test fixtures and every production flow
    (invites, admin) already creates the row explicitly.
