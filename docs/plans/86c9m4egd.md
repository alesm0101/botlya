# Plan: USERNAME_FIELD = "email" (collapse warning, align with Django convention)

**Task ID:** 86c9m4egd
**Branch:** `86c9m4egd/email-as-username-field`
**Status:** IMPLEMENTED

## Summary

Resolve `auth.W004` and align `accounts.User` with the modern Django/SaaS convention by switching `USERNAME_FIELD` from `"username"` to `"email"`. The original ticket asked for an analysis of a `User` + `Profile` split — we discussed it, ruled it out as over-engineering for our current shape, and chose **Option B** (just fix the auth identifier). No model-shape refactor, no `Profile` table.

Concretely:
- `User.email` becomes the canonical auth identifier (it already was, in practice — this just makes Django's contract agree).
- `User.username` stays as-is: optional, non-unique, used as a display handle. The `auth.W004` warning goes away because `username` is no longer `USERNAME_FIELD`.
- A custom `UserManager` is added so `create_user(...)` works correctly without a unique `username`.
- `views_auth.login_view` keeps working (it already passes the email to `authenticate(username=email, ...)`); we just clean up the now-stale historical comment block in `accounts/models.py`.

## Why we ruled out the deeper refactor (User + Profile)

- We have 8 fields on `User` and a clean separation already (`WorkspaceMembership` for tenant-scoped roles, `TenantProfile` for tenant-level settings).
- Splitting today touches every serializer, the frontend `AuthUser`, and a chain of migrations — high cost, speculative benefit.
- Option B fixes the actual problem (the warning + footgun) at low cost. If a per-tenant `Profile` need shows up later, we can add it then.

## Steps

### 1. Add a custom `UserManager`

Live in `backend/accounts/models.py`. Email-first signature, but tolerant of legacy callers that don't pass an email — `User.save()` already injects a placeholder for that case (105 of our 108 `create_user(...)` test call sites don't pass an explicit email and rely on this).

```python
class UserManager(BaseUserManager):
    def create_user(self, email=None, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email=None, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        return self._create_user(email, password, **extra_fields)

    def _create_user(self, email, password, **extra_fields):
        user = self.model(email=self.normalize_email(email) if email else "", **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user
```

### 2. Set `USERNAME_FIELD` and `REQUIRED_FIELDS` on `User`

```python
class User(AbstractUser):
    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []  # createsuperuser only prompts for email + password
    objects = UserManager()
    ...
```

Keep the rest of the model unchanged. `username` stays as `CharField(max_length=150, blank=True)`, non-unique, display-only.

### 3. Rewrite the historical comment block in `accounts/models.py`

Lines 56-65 today document why we didn't switch to email-as-USERNAME-FIELD (the old axes interaction). Replace with a short note explaining the current state:
- `USERNAME_FIELD = "email"` (the canonical identifier).
- `username` is a display handle, intentionally non-unique.
- Axes config: lockout key still uses `"username"` literal (axes' own field naming), but the value passed is the email. No behavior change vs. today.

### 4. Migration

Run `manage.py makemigrations accounts` — Django records `USERNAME_FIELD` and the manager swap as a state-only migration (no SQL). Commit the generated file as `accounts/migrations/000X_email_as_username_field.py`.

### 5. Verify auth flows still work

These are already exercised by the existing test suite, but I'll add explicit assertions where coverage is thin:
- `views_auth.login_view`: passes email to `authenticate(...)`. With `USERNAME_FIELD="email"`, the `ModelBackend` now also resolves by email (was previously dependent on the allauth backend reaching it first). Tests in `test_authentication.py` / `test_login.py` cover this.
- axes: `AXES_LOCKOUT_PARAMETERS = [["username", "ip_address"]]` is the axes-level field name (a label, not USERNAME_FIELD). We pass `credentials={"username": email}` explicitly, so behavior is unchanged. Test: lockout after 5 failures still works (covered).
- `AXES_RESET_ON_SUCCESS`: this is what historically broke. With email-as-USERNAME-FIELD, axes' coordination with the Model backend now aligns instead of getting confused by username/email mismatch. Add an explicit test: failing 4×, then succeeding, then failing 4× more should NOT lock out (counter was reset).
- allauth: `ACCOUNT_LOGIN_METHODS = {"email"}` already resolves by email. With USERNAME_FIELD="email", both auth backends agree on lookup. No change required.
- hijack: `request.session["hijack_history"]` stores PKs (UUIDs), not usernames. No change.

### 6. Verify `auth.W004` is gone

Run `manage.py check` — the warning should be gone (because `username` is no longer `USERNAME_FIELD`).

### 7. Verify `createsuperuser` works

Manual smoke test: `docker compose exec backend python manage.py createsuperuser` should now prompt for **email** + password (instead of username + email + password).

### 8. New tests

Add to `backend/accounts/tests/test_models.py`:
- `test_username_field_is_email`: assert `User.USERNAME_FIELD == "email"`.
- `test_create_user_legacy_call_still_works`: `User.objects.create_user(username="x", password="y")` produces a user with a placeholder email and a non-unique `username` (preserves backward-compat for the 105 existing call sites).
- `test_create_user_with_email_first`: `User.objects.create_user(email="x@y.com", password="z")` works — the new idiomatic call.
- `test_authenticate_by_email`: `authenticate(request, username="x@y.com", password="...")` returns the user (verifies the ModelBackend now resolves by email).
- `test_axes_reset_on_success`: 4 bad logins → 1 good login → 4 bad logins → still allowed (the historical fragile path is now solid).

### 9. `manage.py check` clean

Ensure `0 issues identified`. Today: 1 warning (auth.W004). Goal: 0.

### 10. ARCHITECTURE.md update

Short addendum under the `accounts/` description: "Auth identifier is `email` (USERNAME_FIELD); `username` is an optional display handle, intentionally non-unique."

## Files to create / modify

**Modified:**
- `backend/accounts/models.py` — add `UserManager`, set `USERNAME_FIELD`/`REQUIRED_FIELDS`, rewrite comment block.
- `backend/accounts/tests/test_models.py` — new tests (5 above).
- `docs/ARCHITECTURE.md` — short addendum.

**New:**
- `backend/accounts/migrations/000X_email_as_username_field.py` — auto-generated.
- `docs/plans/86c9m4egd.md` (this file).

**Not modified:**
- `backend/api/views_auth.py` — already passes email to `authenticate(...)`. Keeping the `username=email` argument label is fine (it's how `authenticate` accepts the value; the actual lookup field is now `email` on the backend side).
- `backend/config/settings.py` — axes / allauth config already correct for email-based auth.
- All 108 existing `create_user(...)` test call sites — backward-compatible thanks to the placeholder fallback in `User.save()`.

## Dependencies

None.

## Risks / Considerations

- **Migration**: state-only, no SQL. Zero downtime, safe to roll forward and back.
- **Existing test churn**: zero expected, because the manager keeps accepting `username=...` as an extra field and `User.save()` injects a placeholder email when missing.
- **`createsuperuser` interactive prompts change**: prompts for email instead of username. The existing prod superuser keeps working — only the create-flow changes.
- **Mass username collision risk in prod**: there's no DB-level uniqueness change, so no migration risk on existing data. Two users with the same `username` (display) keep coexisting.
- **External integrations that hardcode `username`**: I checked — no internal code does `User.objects.get(username=...)`. allauth/axes/hijack reference `USERNAME_FIELD` indirectly, so they automatically pick up the new value.
- **Axes historical issue**: the comment in `models.py` says it broke last time. The most likely root cause is fixed now (axes 8.3 + allauth 65 handle email-as-USERNAME-FIELD natively). If it resurfaces, we'd see it in the failing-then-success test sequence — explicit coverage added in step 8.

## Acceptance criteria

- [ ] `manage.py check` reports 0 issues (auth.W004 is gone).
- [ ] `User.USERNAME_FIELD == "email"`, `User.REQUIRED_FIELDS == []`.
- [ ] `User.objects.create_user(email="x@y.com", password="z")` works.
- [ ] `User.objects.create_user(username="legacy", password="z")` still works (placeholder email assigned).
- [ ] Login via `/api/auth/login/` works as before.
- [ ] axes lockout + reset-on-success: 4 fails → success → 4 more fails does NOT lock out.
- [ ] Full backend test suite green (target: 365 + 5 new = 370 OK).
- [ ] `createsuperuser` smoke-tested: prompts for email + password.
