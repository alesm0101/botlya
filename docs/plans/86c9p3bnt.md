# Plan: Audit log expanded user identity + self-service email change (verification flow)

**Task ID:** 86c9p3bnt
**Branch:** `86c9p3bnt/audit-user-and-email-change`
**Status:** IMPLEMENTED

## Summary

Two changes shipped together, with a third deliverable that pre-builds reusable infrastructure:

1. **AuditLog API** — expose the actor as `{id, username, email}` so the frontend can fall back to email when `username` is empty (it now is, after #54). Plus fix a latent type bug (`AuditLogUserSerializer.id` was `IntegerField` but pks are UUIDs).
2. **Self-service email change with verification flow** — let signed-in users change their own email from the SPA via a two-step verification process (request → confirmation link → swap).
3. **Reusable email-confirmation building blocks** — the same machinery (allauth `EmailConfirmation`, mail template, SPA confirmation page) is designed so that when public signup/onboarding lands later, turning on `ACCOUNT_EMAIL_VERIFICATION = "mandatory"` reuses 100% of this work.

## Decisions

### A. Verification flow (not direct change)
Two-step: request → email with link → user clicks → swap. Full discussion in the previous turn; user picked verification.

### B. Endpoints split, not jammed into `me_view`
- `POST /api/auth/me/email/` — request a change (creates pending `EmailAddress`, sends confirmation mail).
- `GET /api/auth/me/email/pending/` — current pending email if any (for the SPA's "Pending: confirm at X" banner).
- `DELETE /api/auth/me/email/pending/` — cancel.
- `POST /api/auth/me/email/resend/` — resend the confirmation link.
- `POST /api/auth/email/confirm/<key>/` — public (no auth required, the key is the proof) — confirms + swaps primary + updates `User.email`.

### C. Build on top of allauth's `EmailAddress` + `EmailConfirmation` (not a parallel system)
Allauth ships with a battle-tested email-confirmation token system: `EmailAddress` (one-to-many with User), `EmailConfirmation` (token + expiry + sent timestamp). The native signup flow uses these too. Building on them means: the same mail template, the same confirmation route, the same edge cases (expiry, re-send) work for both flows.

---

## Steps

### Part 1 — AuditLog: expand user identity

#### Backend

1. `backend/api/serializers.py`:
   - `AuditLogUserSerializer.id`: `UUIDField(allow_null=True)` (was `IntegerField`).
   - `AuditLogUserSerializer`: add `email = CharField(allow_null=True)`.
   - `AuditLogSerializer.get_user`: return `{id, username, email}` (current values from `obj.user`, not snapshots; empty strings normalized to `None`).

2. Backend test in `backend/api/tests/test_audit_log.py`:
   - Mutate `user.email` after the audit row is written, re-read the audit endpoint, assert response shows the *current* email.
   - Assert `id` is a UUID string in the response.

#### Frontend

3. `frontend/src/lib/audit.ts`: `AuditUser.id` → `string`, add `email: string | null`.

4. `frontend/src/components/AuditLogSheet.tsx`: replace `e.user?.username ?? t('audit.systemUser')` with a small `formatActor(u, t)` helper that returns `u.username || u.email || t('audit.systemUser')`. Same fix in the filter map (~line 162).

---

### Part 2 — Self-service email change (verification flow)

#### Backend

5. `backend/api/views_auth.py`: new endpoints (each with `@extend_schema` for Swagger):

   **`POST /api/auth/me/email/`** (`request_email_change_view`):
   - Body: `{ current_password: str, new_email: str }`
   - Validate: `current_password` matches; `new_email` is a valid email; not equal to current; not used by another `User`; not used by a verified `EmailAddress` of another user.
   - On success: in a transaction
     - Delete any existing **pending** (unverified) `EmailAddress` rows for this user (so re-requesting overwrites the previous pending).
     - Create `EmailAddress(user=u, email=new_email, primary=False, verified=False)`.
     - Call `email_address.send_confirmation(request)` — allauth fires the email and creates the `EmailConfirmation` token.
   - Return `202 { detail: "Confirmation sent.", pending_email: <new> }`.
   - Field-level errors: `{current_password|new_email: "..."}` with `400`.

   **`GET /api/auth/me/email/pending/`** (`pending_email_view`):
   - Returns `{ pending_email: <str> | null, sent_at: <iso> | null }`. Used by the SPA banner.

   **`DELETE /api/auth/me/email/pending/`** (`cancel_pending_email_view`):
   - Deletes the pending `EmailAddress` + its `EmailConfirmation` rows. `204`.

   **`POST /api/auth/me/email/resend/`** (`resend_email_confirmation_view`):
   - Locates the pending `EmailAddress`, calls `send_confirmation(request)` again.
   - Throttle: reuse `ForgotPasswordThrottle`'s pattern (3/5min per user) to avoid abuse.
   - `200 { detail: "Confirmation re-sent." }` or `404` if no pending.

   **`POST /api/auth/email/confirm/<key>/`** (`confirm_email_view`):
   - Public (no `IsAuthenticated`) — the key IS the proof.
   - Lookup: `EmailConfirmation.objects.get(key=key)`. Verify not expired (allauth uses `ACCOUNT_EMAIL_CONFIRMATION_EXPIRE_DAYS = 3` by default).
   - Confirm via `confirmation.confirm(request)` — flips `EmailAddress.verified = True`.
   - **Swap primary + update User.email** in the same transaction:
     ```python
     with transaction.atomic():
         confirmation.confirm(request)
         old = EmailAddress.objects.filter(user=user, primary=True).first()
         new_addr = confirmation.email_address
         if old and old.pk != new_addr.pk:
             old.primary = False
             old.save(update_fields=["primary"])
         new_addr.primary = True
         new_addr.save(update_fields=["primary"])
         user = new_addr.user
         user.email = new_addr.email
         user.save(update_fields=["email"])
         _audit_email_change(user, old.email if old else None, new_addr.email)
     ```
   - Return `200 { detail: "Email updated.", email: <new> }`.
   - Errors: `400` on expired/invalid key, `409` if the email is now in use by someone else (race condition).

6. **Audit entry helper** in `backend/api/views_auth.py` (or `core/audit.py`):
   ```python
   def _audit_email_change(user, old_email, new_email):
       AuditLog.objects.create(
           user=user, workspace=None,
           action="update", model_name="User",
           object_id=str(user.pk),
           object_repr=new_email,
           metadata={"changed_fields": {"email": {"from": old_email, "to": new_email}}},
       )
   ```

7. **Mail template**: `backend/templates/account/email/email_confirmation_subject.txt` and `email_confirmation_message.txt` (allauth's default paths). The template receives `activate_url` from allauth — point it at the SPA route:
   - `ACCOUNT_EMAIL_CONFIRMATION_URL` → set in settings to `f"{FRONTEND_URL}/confirm-email/{{key}}"` so allauth generates SPA-friendly URLs.
   - The message is generic ("Confirm your email at <appname>") so the same template serves signup verification later.

8. URLs in `backend/api/urls.py`:
   ```python
   path("auth/me/email/", auth_views.request_email_change_view),
   path("auth/me/email/pending/", auth_views.pending_email_view),
   path("auth/me/email/resend/", auth_views.resend_email_confirmation_view),
   path("auth/email/confirm/<str:key>/", auth_views.confirm_email_view),
   ```

9. Backend tests in `backend/api/tests/test_auth_api.py` — new class `EmailChangeAPITest`:
   - Request: success → pending row + confirmation email sent (use `mail.outbox`).
   - Request: wrong password → 400 `current_password`.
   - Request: same as current → 400 `new_email`.
   - Request: email used by another (verified) user → 400 `new_email`.
   - Request: invalid email format → 400 `new_email`.
   - Request: anonymous → 403.
   - Re-request overwrites the previous pending (no two pending at once).
   - Pending GET / DELETE / Resend round-trips.
   - Confirm: valid key → 200, `User.email` updated, `EmailAddress` primary swapped, audit entry written.
   - Confirm: expired key → 400.
   - Confirm: invalid key → 400.
   - Confirm: race — email taken between request and confirm by another user → 409.
   - After confirm: login with new email succeeds, login with old email fails, current session keeps working.
   - Audit entry shape verified (model_name="User", from/to in metadata).

#### Frontend

10. `frontend/src/lib/auth.ts`: new helpers
    - `requestEmailChange({ current_password, new_email })`
    - `getPendingEmail()`
    - `cancelPendingEmail()`
    - `resendEmailConfirmation()`
    - `confirmEmailChange(key)`

11. `frontend/src/pages/settings/ProfilePage.tsx`:
    - Add an "Edit email" button next to the email display.
    - On click → URL-driven modal `?modal=change-email`.
    - Below the email: render a pending banner if `getPendingEmail()` returns one — "Pending: confirm at <new>" + Resend + Cancel.

12. `frontend/src/components/profile/ChangeEmailModal.tsx` (new, URL-driven, mirrors `EditWorkspaceModal` from #52):
    - `react-hook-form` + zod: `{ current_password, new_email }`.
    - Destructive `<Alert>` upfront: "We'll send a confirmation link to the new address. Your login email won't change until you click the link."
    - On submit → `requestEmailChange()` → toast "Check your inbox" → close modal → ProfilePage refetches the pending banner.
    - Field-level errors via `form.setError`.

13. `frontend/src/pages/auth/ConfirmEmailPage.tsx` (new):
    - Route: `/confirm-email/:key` (route added in `App.tsx` / router config).
    - On mount: `confirmEmailChange(key)` → render success ("Your email has been updated") or error ("Link expired" / "Already used" / "Email no longer available").
    - Success: refresh `useAuthStore` if the user is logged in; show CTA "Go to dashboard" or "Log in with new email".
    - **Built generically** so the same page handles future signup verification (the API response distinguishes via a `context` field if needed, or we keep one route and the UI is identical for both flows).

14. **i18n**: new keys under `profile.email.*` and `confirmEmail.*`:
    - `profile.email.editAction`, `modalTitle`, `currentPassword*`, `newEmail*`, `urlWarningTitle`, `urlWarning`, `submitAction`, `pendingBanner`, `resendAction`, `cancelAction`, `successToast`.
    - `confirmEmail.loading`, `success`, `errorExpired`, `errorInvalid`, `errorTaken`, `goDashboard`, `goLogin`.
    - All keys in BOTH `en.json` and `es.json` (CLAUDE.md rule).

---

### Part 3 — Reusable building blocks for future signup verification

These come for free from building Part 2 on top of allauth, and are explicitly documented in the plan so the future signup ticket scopes correctly.

15. **Mail template** (`templates/account/email/email_confirmation_*.txt`) is generic — works for both email change and signup. No changes needed when signup ships.

16. **`POST /api/auth/email/confirm/<key>/`** is generic (uses allauth's `EmailConfirmation` regardless of the trigger). When signup ships:
    - Set `ACCOUNT_EMAIL_VERIFICATION = "mandatory"` in settings → allauth's signup flow now creates `EmailAddress(verified=False)` and sends a confirmation via the same template.
    - The confirm endpoint already exists; the SPA route already exists; the mail already works.
    - Only delta: an SPA signup form + a small adjustment to the confirm-page success copy ("Welcome!" vs "Email updated").

17. **`/confirm-email/:key` page** is generic: handles any `EmailConfirmation` regardless of context. When signup ships, the link-from-email lands here, succeeds, the new user gets logged in (or redirected to login).

18. **Document in `docs/ARCHITECTURE.md`**: an "Email verification" subsection explaining the building blocks and exactly what changes when signup verification is enabled (it's literally one settings toggle + a signup form, nothing else).

---

## Files to create / modify

**Modified:**
- `backend/api/serializers.py` — `AuditLogUserSerializer` (id type + email), `AuditLogSerializer.get_user`.
- `backend/api/views_auth.py` — 5 new views (request/pending get/cancel/resend/confirm) + `_audit_email_change` helper.
- `backend/api/urls.py` — 4 new routes.
- `backend/config/settings.py` — `ACCOUNT_EMAIL_CONFIRMATION_URL` = SPA route, optional `ACCOUNT_EMAIL_CONFIRMATION_EXPIRE_DAYS` (default is 3, fine to leave).
- `backend/api/tests/test_audit_log.py` — assert new fields + current-not-snapshot.
- `backend/api/tests/test_auth_api.py` — new `EmailChangeAPITest` class (~15 tests).
- `frontend/src/lib/audit.ts` — `AuditUser` shape.
- `frontend/src/lib/auth.ts` — 5 new helpers.
- `frontend/src/components/AuditLogSheet.tsx` — `formatActor` fallback chain.
- `frontend/src/pages/settings/ProfilePage.tsx` — Edit-email button + pending banner.
- `frontend/src/i18n/locales/en.json`, `es.json` — new keys.
- `frontend/src/App.tsx` (or router config) — register `/confirm-email/:key`.
- `docs/ARCHITECTURE.md` — Email verification subsection.

**New:**
- `backend/templates/account/email/email_confirmation_subject.txt`
- `backend/templates/account/email/email_confirmation_message.txt`
- `frontend/src/components/profile/ChangeEmailModal.tsx`
- `frontend/src/pages/auth/ConfirmEmailPage.tsx`
- `docs/plans/86c9p3bnt.md` (this file).

**No DB migrations** (allauth's `EmailAddress`/`EmailConfirmation` tables already exist).

## Dependencies

None. Allauth is installed; SMTP/console backend is already configured.

## Risks / Considerations

- **`AuditUser.id` type change** (`number` → `string`): TS-only, runtime values were always UUID strings. Grep confirms zero callers do math on the id.
- **Pending email persistence**: if a user requests change → never confirms → requests again, the second request must overwrite the first cleanly. Covered by step 5 (delete-then-create) and a test.
- **Race condition**: between request and confirm, another user could grab the same email. Confirm handler returns 409 with a clear message; user can request a new change. Cheap to test (insert a verified `EmailAddress` after request, before confirm).
- **Token expiry**: allauth default is 3 days. Documented in confirm-page error copy. No change unless we want to override.
- **SMTP in prod**: console backend works for dev (mail prints to stdout). Prod needs real SMTP env vars; ours already configured for `forgot-password`, so reusing the same channel.
- **Frontend SMTP-aware UX**: in dev the email never "arrives" anywhere visible to the user — we should log the dev URL in the backend (mirror what `forgot_password` does at line 342) so devs can copy/paste while testing.
- **Old `EmailAddress` row is deleted on confirm** (decided: we don't expose multi-email anywhere in the SPA today, so leaving the old row as a "secondary" would be invisible DB noise). The confirm transaction deletes any non-pending `EmailAddress` for the user, then promotes the pending one to primary. Users created without an `EmailAddress` row at all (admin-created, etc.) work fine — confirm just creates the primary fresh.
- **i18n discipline**: every new key in en.json must also exist in es.json.
- **Hidden Vitest absence**: feature tests for the new frontend pages will be added when the test infra ticket #86c9m4ef7 lands. For this PR, the test plan in the PR body documents the manual flow.

## Acceptance criteria

- [ ] `AuditLogSerializer` returns `user: {id, username, email}` (or `null` when deleted).
- [ ] `AuditLogUserSerializer.id` is a `UUIDField`.
- [ ] `AuditLogSheet.tsx` falls back to email → "System".
- [ ] `POST /api/auth/me/email/` requires current password, validates uniqueness, creates pending `EmailAddress`, sends confirmation email.
- [ ] Pending GET / DELETE / Resend round-trip works.
- [ ] `POST /api/auth/email/confirm/<key>/` swaps primary + updates `User.email` + writes audit entry.
- [ ] After confirm: login with new email succeeds, login with old email fails, current session keeps working.
- [ ] Frontend: Edit-email modal + pending banner + confirmation page all wired and i18n-complete (en + es).
- [ ] `docs/ARCHITECTURE.md` documents the building blocks and the one-toggle path to enable signup verification.
- [ ] Backend test suite green (target: 372 + ~17 new = ~389 OK).
- [ ] Frontend `pnpm tsc -b --noEmit` and `pnpm lint` green.
