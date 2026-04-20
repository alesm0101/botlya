# Plan: Profile — edit first_name / last_name + change password from the dashboard

**Task ID:** 86c9dgzpn
**Branch:** `86c9dgzpn/profile-edit-name-change-password`
**Status:** IMPLEMENTED

## Summary

Two inline capabilities in the existing `ProfilePage`:
1. Editable first name / last name (inline form saving via `PATCH /api/auth/me/`).
2. Change password without leaving the dashboard (dialog + new endpoint `POST /api/auth/change-password/`).

No schema changes. Backend gets two new view functions plus tests. Frontend gets two typed lib wrappers plus UI sections and i18n. Auth store is updated after a successful profile update so the header reflects changes immediately.

## Steps

### 1. Backend

#### 1a. Extend `/api/auth/me/` to accept PATCH

- Change `me_view` to `@api_view(["GET", "PATCH"])`.
- On PATCH, validate and save `first_name` + `last_name` (max 150, both optional strings; reject other fields).
- Return the same `_user_payload(user)` shape as GET.
- Update `@extend_schema` with a PATCH request serializer + response.

#### 1b. Add `POST /api/auth/change-password/`

- Function-based view in `api/views_auth.py` with `@extend_schema`.
- Accepts `{current_password, new_password, confirm_password}`.
- Validations in order:
  - All three fields required → 400.
  - `confirm_password == new_password` → 400 `{"confirm_password": "..."}`.
  - `user.check_password(current_password)` → 400 `{"current_password": "..."}` (use 400 not 401 — the user IS authenticated; the failure is field-level input validation).
  - Django `validate_password(new_password, user)` → 400 `{"new_password": [messages...]}`.
  - `new_password != current_password` → 400 `{"new_password": "New password must differ from current."}`.
- On success: `user.set_password(new)`, `user.save()`, `update_session_auth_hash(request, user)` so the session stays valid.
- Return `{"detail": "Password changed."}` 200.

#### 1c. URLs

- Add `path("auth/change-password/", auth_views.change_password_view, name="auth-change-password")` to `api/urls.py`.
- The `/api/auth/me/` path stays the same, just gains PATCH.

#### 1d. Tests (`backend/api/tests/test_auth_api.py`)

- `test_me_patch_updates_first_and_last_name`
- `test_me_patch_ignores_unknown_fields` (e.g. trying to PATCH role, email, is_staff — should not change)
- `test_me_patch_rejects_anonymous`
- `test_change_password_success` — current ok, new valid, session stays valid after.
- `test_change_password_wrong_current` — 400.
- `test_change_password_mismatch_confirm` — 400.
- `test_change_password_too_short` — 400 with Django validator message.
- `test_change_password_same_as_current` — 400.
- `test_change_password_rejects_anonymous` — 403.

### 2. Frontend

#### 2a. Lib (`frontend/src/lib/auth.ts`)

- Add types:
  ```ts
  export interface UpdateMePayload { first_name?: string; last_name?: string }
  export interface ChangePasswordPayload {
    current_password: string
    new_password: string
    confirm_password: string
  }
  ```
- Add wrappers:
  - `updateMe(payload)` → `PATCH /auth/me/`, returns `User`.
  - `changePassword(payload)` → `POST /auth/change-password/`, returns `{detail: string}`.

#### 2b. Store (`frontend/src/stores/auth.ts`)

- Add `setUser(user)` action (if not already present) so the profile update can refresh the logged user in the store without a full refetch.

#### 2c. ProfilePage UI redesign

Replace the current plain two-card layout with a cleaner structure:

**1. Header band (new top section)**

- Big letter avatar on the left — same initial logic as the sidebar header avatar (first letter of first_name / username / email, same colors). Size ~64px.
- To the right of the avatar: display name on top (first_name + last_name, fall back to username), email below in muted color. Role pill to the right (or below email on mobile).
- Single "Edit" button aligned right opens a Dialog with the `first_name` + `last_name` form (react-hook-form + zod). Submit → `updateMe` → toast + `setUser(updated)` + close dialog.

**2. Horizontal separator**

- `<hr className="border-border">` between the header band and the sections below.

**3. Security card**

- "Change password" row with a "Change password" button. Opens a shadcn `Dialog` with 3 fields: `current_password`, `new_password`, `confirm_password` (react-hook-form + zod).
- Zod schema: `new_password` min 8, `confirm_password` must match.
- Submit → `changePassword` → on success close dialog + toast. On error, surface `current_password` or `new_password` field errors.

**4. Preferences card** (as is)

- Keep the existing UI language + theme switchers. No behavior changes.

Notes:
- Email is shown in the header band as read-only text (email change is out of scope — lives in the roadmap ticket 86c9dh053).
- Role is read-only (non-editable; a tenant admin changes roles from the future Team page).
- The old "Account" card with name / email / role goes away; its data now lives in the header band.

#### 2d. i18n (`frontend/src/i18n/locales/{en,es}.json`)

New keys under `profile.*`:
- `profile.accountInfo`, `profile.firstName`, `profile.lastName`
- `profile.accountEdit`, `profile.accountSave`, `profile.accountCancel`
- `profile.accountSaved`, `profile.accountSaveError`
- `profile.security`, `profile.securityHint`
- `profile.changePassword`, `profile.changePasswordBtn`
- `profile.currentPassword`, `profile.newPassword`, `profile.confirmPassword`
- `profile.passwordChanged`, `profile.passwordChangeError`
- `profile.passwordMismatch`, `profile.passwordTooShort`

### 3. Docs

- Update `backend/api/llm-api.md` (or whichever auth doc exists) with PATCH `/auth/me/` and POST `/auth/change-password/`.
  - If no such file exists, skip — ARCHITECTURE.md already describes the auth flow at a high level and doesn't need changes for these endpoints.

## Files to create/modify

### Backend
- `backend/api/views_auth.py` — extend `me_view`, add `change_password_view`.
- `backend/api/urls.py` — register `auth/change-password/`.
- `backend/api/tests/test_auth_api.py` — new test cases.

### Frontend
- `frontend/src/lib/auth.ts` — add `updateMe` + `changePassword` typed wrappers + payload types.
- `frontend/src/stores/auth.ts` — ensure a `setUser` action exists.
- `frontend/src/pages/settings/ProfilePage.tsx` — new editable Account info + Security sections.
- `frontend/src/i18n/locales/en.json` + `es.json` — new keys.

### Docs
- `docs/plans/86c9dgzpn.md` — this plan.

## Dependencies

None. No new packages required — shadcn `Form`, `Dialog`, `Input`, `Button` are already installed. Django `validate_password`, `update_session_auth_hash`, `check_password` / `set_password` are all stdlib-in-Django.

## Risks / Considerations

- **Session invalidation on password change**: without `update_session_auth_hash`, changing the password would log the user out. We call it to keep the session valid — standard practice.
- **`me_view` currently only allows GET**: switching to `[GET, PATCH]` is backwards compatible; existing frontend `getMe()` stays as a GET. No risk of breaking.
- **Unknown-field tolerance**: a malicious client could try `{is_staff: true}` on PATCH. The view explicitly whitelists fields — do not use a ModelSerializer with full fields.
- **Pre-existing TS errors in ProfilePage**: the settings pages have ~7 pre-existing TS errors unrelated to this ticket (Select value `string | null` incompatibilities, etc.). Not in scope; don't fix unless my changes touch the exact same lines.
- **ProfilePage stale theme/localStorage state**: already known; out of scope (covered in the roadmap ticket 86c9dh053).
- **Password strength UX**: we surface Django validator messages verbatim; the frontend zod schema only checks min 8. Aligning zod closer to Django validators (common passwords, etc.) is a nice-to-have but not necessary — the backend is authoritative.
