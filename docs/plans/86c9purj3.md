# Plan: Two-factor authentication (TOTP)

**Task ID:** 86c9purj3
**Branch:** `86c9purj3/totp-2fa`
**Status:** IMPLEMENTED

## Summary

Optional second auth factor via TOTP (Google Authenticator / Authy / 1Password / etc.). When 2FA is enabled, login becomes a two-step flow: email + password produces a short-lived signed token; user submits the token + 6-digit code at `/api/auth/login/otp/` and gets the session. Recovery codes (10 single-use, hashed in DB) cover the lost-phone case. Self-service from `/profile`. Hijack bypasses 2FA so staff can still help users locked out.

**Three enforcement levels**:
1. **Individual opt-in** — any user enables from `/profile`.
2. **Tenant enforcement** — tenant owner toggles `Tenant.require_2fa = True` from `/settings`. All users in that tenant are forced into 2FA setup at next login.
3. **Platform enforcement** — Django staff flips the same `Tenant.require_2fa` field via `/admin/tenants/tenant/`.

**Social login (Google) is gated** by 2FA via `BotlyaSocialAccountAdapter.pre_social_login` — same OTP step as email/password.

## Decisions (recommended; please confirm before I lock the plan)

| # | Question | Recommendation |
|---|---|---|
| A | Library | **`django-otp` + `django-otp-totp`** (de facto standard, ~3M downloads/mo, includes admin) |
| B | Recovery codes | 10 single-use, **hashed at rest** (so DB compromise doesn't leak them), shown plaintext exactly once, regenerable |
| C | Login flow shape | Partial response with `requires_otp: true` + signed token (15-min TTL, signed with `user_id` and `issued_at`); separate `POST /api/auth/login/otp/` to complete |
| D | Backup-code login | Same endpoint, separate validator; differentiated by length / format (TOTP is 6 digits; recovery codes are 10 chars `[A-Z0-9]`) |
| E | Allauth signup-time 2FA | **Not handled** — signup is invite-only and not user-facing; users enable from `/profile` after first login |
| F | Hijack interaction | **Bypasses 2FA** — `hijack_started` runs the regular `login()` without the OTP gate. Verified by test |
| G | Social login gate | **Yes** — `BotlyaSocialAccountAdapter.pre_social_login` raises `ImmediateHttpResponse` redirecting to `/login?otp_token=…` when the user has 2FA. SPA reads the query param and shows the OTP step. |
| H | Enforcement model | Single `Tenant.require_2fa: bool`. Tenant owner toggles via `/settings`; Django staff toggles via `/admin/tenants/tenant/`. Same gate, two UIs. |
| I | Forced setup flow | When user logs in and `tenant.require_2fa=True` AND `not has_confirmed_2fa(user)`, login response carries `requires_2fa_setup: true` instead of completing. SPA mounts a fullscreen forced Setup2FAModal blocking the dashboard until the user enrolls. |

Plus two implicit ones:
- **Rate-limiting**: extend axes to count failed `/login/otp/` attempts the same way as failed passwords (5 fails / 30 min by config). Avoids brute-force of the 10⁶ space.
- **QR rendering**: server returns the `otpauth://` URI; SPA renders the QR client-side using `qrcode.react` (~10kb, pinned).

## Steps

### Backend

1. **Dependencies** in `backend/requirements.txt` (pinned exact):
   ```
   django-otp==1.6.1
   qrcode==8.2
   ```
   Note: `django-otp-totp` is bundled inside `django-otp` since v1.x — single package suffices.

2. **`INSTALLED_APPS`** add: `"django_otp"`, `"django_otp.plugins.otp_totp"`, `"django_otp.plugins.otp_static"` (the static plugin holds recovery codes as a `StaticDevice` — its name is misleading; it's the canonical home for backup codes in django-otp).

3. **No `OTPMiddleware`** registration. The default middleware enforces 2FA on EVERY authenticated request; we want it ONLY at login. We'll integrate manually in `login_view`.

4. **`Tenant.require_2fa`** new field (`backend/tenants/models.py`):
   ```python
   require_2fa = BooleanField(
       default=False,
       help_text="When True, all users in this tenant are forced to set up 2FA at login.",
   )
   ```
   Plus migration. No backfill needed — default False matches existing behavior.

5. **`login_view`** in `backend/api/views_auth.py`:
   - After `authenticate(...)` succeeds, branch:
     - User has confirmed TOTP device → return `202 { "requires_otp": True, "otp_token": <signed> }` (no `login()` call). Token uses `django.core.signing.TimestampSigner` (`max_age=900`, payload `{ "uid": str(user.pk) }`).
     - User has NO 2FA AND `user.tenant and user.tenant.require_2fa` → return `202 { "requires_2fa_setup": True, "setup_token": <signed> }`. SPA shows the forced Setup2FAModal with this token; the setup endpoints accept the token in lieu of a real session for the enrollment flow.
     - Otherwise → keep current behavior (call `login()`, return user payload).

6. **New endpoints** (add to `backend/api/views_auth.py` or a new `views_2fa.py` — decide; new file keeps `views_auth.py` lean):

   - `POST /api/auth/login/otp/` (anonymous):
     - Body: `{ otp_token, code }`.
     - Verify the signed token (re-signs with the same signer, max_age=900). If invalid/expired → 400.
     - Resolve user from token. If their TOTPDevice has been removed since the token was issued → treat as success path without 2FA (edge case, refuse with 400 to avoid privilege confusion).
     - Validate `code`:
       - 6 digits → match against `device.verify_token(code)`.
       - 10 chars `[A-Z0-9]` → look up against the user's `StaticDevice` (recovery codes), consume on match (single-use).
     - On success → call `login(request, user)`, return the same payload as the current `login_view` (use `_user_payload`).
     - On failure → axes-style record (see #6) + 401.

   - `POST /api/auth/me/2fa/setup/` (authenticated **OR** valid `setup_token`):
     - Creates an unconfirmed `TOTPDevice` named `"default"`. Returns `{ "otpauth_uri": <str> }` so the SPA can render the QR locally.
     - If a confirmed device already exists → 400 ("2FA already enabled").
     - **Setup-token auth path**: when called with `Authorization: Bearer <setup_token>` (anonymous user), the view resolves the user from the signed token and proceeds. Used by the forced-setup flow when the user can't authenticate without first enrolling. The `confirm` endpoint accepts the same token.

   - `POST /api/auth/me/2fa/confirm/`:
     - Body `{ code }`. Looks up the user's unconfirmed TOTPDevice; verifies; marks confirmed; generates 10 single-use recovery codes (hashed in `StaticDevice` — django-otp does this for us) and returns them ONCE in the response: `{ "recovery_codes": [...] }`.

   - `POST /api/auth/me/2fa/disable/`:
     - Body `{ current_password, code }`. Verifies password and TOTP code (mirrors `change_password_view` re-auth). Deletes the TOTPDevice + StaticDevice rows. 204.

   - `GET /api/auth/me/2fa/status/`:
     - `{ "enabled": bool, "recovery_codes_remaining": int }` — count unused tokens on the user's StaticDevice.

   - `POST /api/auth/me/2fa/regenerate-codes/`:
     - Body `{ current_password }`. Wipes the existing StaticDevice's tokens, generates 10 new ones, returns them ONCE.

7. **Social login gate** (`backend/accounts/adapter.py`):
   ```python
   class BotlyaSocialAccountAdapter(DefaultSocialAccountAdapter):
       def pre_social_login(self, request, sociallogin):
           # 1. existing not_invited check
           # 2. NEW: 2FA gate
           if sociallogin.is_existing:
               user = sociallogin.user
               if _user_has_2fa(user):
                   token = _generate_otp_token(user)
                   url = f"{settings.FRONTEND_URL}/login?otp_token={token}"
                   raise ImmediateHttpResponse(redirect(url))
               if user.tenant and user.tenant.require_2fa:
                   token = _generate_setup_token(user)
                   url = f"{settings.FRONTEND_URL}/login?setup_token={token}"
                   raise ImmediateHttpResponse(redirect(url))
   ```
   Helpers `_generate_otp_token` and `_generate_setup_token` extracted from `views_2fa.py` so both adapter and views_auth use the same TimestampSigner namespace + payload shape.

8. **Tenant owner toggle UI permission**: extend `WorkspaceViewSetMixin` / Tenant mutations so that flipping `Tenant.require_2fa` requires `is_tenant_owner`. Workspace admin / editor / viewer cannot flip it. Mirrors the existing pattern.

9. **Axes integration for OTP brute-force**:
   - On a failed `/login/otp/` request, manually emit `user_login_failed` signal with credentials so axes records it under the same `email` key as a password failure. Effect: 5 failed OTP attempts in 30 min lock the account out the same way 5 failed passwords do. The user's IP becomes the secondary lockout key — same compound `(email, ip)` rule we already use.
   - This avoids a separate axes config and reuses the existing lockout response handler.

10. **Hijack interaction**:
   - django-hijack's acquire flow calls Django's `login()` directly, NOT through our `login_view`. So the OTP gate doesn't fire. ✓ by design, but covered explicitly by a test.

11. **Migrations**: django-otp ships its own migrations; running `migrate` after adding to `INSTALLED_APPS` creates `otp_totp_totpdevice` and `otp_static_staticdevice`. Plus our new `Tenant.require_2fa` migration. No backfill.

12. **Admin** (`backend/tenants/admin.py`): add `require_2fa` to `TenantAdmin.list_display`, `list_filter`, and `fieldsets`. Django staff can flip it from `/admin/tenants/tenant/<id>/change/`.

13. **Schema**: update `LoginResponse` in `@extend_schema` to be a `OneOf` between the existing payload, `{ requires_otp, otp_token }`, and `{ requires_2fa_setup, setup_token }`. Pragmatic: make all fields optional and document the three branches. Slightly fuzzier types; acceptable for v1.

14. **Tests** (`backend/api/tests/test_2fa_api.py`, ~18):
    - Setup: anonymous → 403; authenticated → returns `otpauth_uri`; calling twice when already confirmed → 400.
    - Confirm: wrong code → 400; right code → marks confirmed + returns 10 recovery codes.
    - Status: reflects enabled state and remaining codes count.
    - Login when 2FA enabled: password-only response is `requires_otp=True` (no session created).
    - `/login/otp/`: invalid token → 400; expired token → 400 (manipulate `TimestampSigner`); wrong code → 401; valid 6-digit code → 200, session created.
    - Recovery code login: 10-char code → 200, code consumed (re-using returns 401).
    - Disable: wrong password → 400; right password + right code → 204; subsequent login skips OTP.
    - Regenerate codes: invalidates old, returns 10 new.
    - Hijack bypass: staff acquires 2FA-enabled user, gets a session without OTP prompt.
    - Axes: 5 failed OTP attempts → 6th gets 429 (locked out).
    - **Tenant enforcement**: tenant owner flips `require_2fa`, member without 2FA logs in → response is `requires_2fa_setup`.
    - Tenant member with 2FA already → normal OTP flow (no forced setup).
    - Tenant owner can flip `require_2fa` via `/api/workspaces/...` patch (or whatever endpoint we expose); editor/viewer/non-member cannot.
    - Django staff flips `require_2fa` via `/admin` (covered indirectly — Django admin tests rarely add value beyond the model field test).
    - **Setup-token flow**: `/2fa/setup/` and `/2fa/confirm/` accept a valid setup_token in `Authorization: Bearer …` for an anonymous request; reject expired/invalid token.
    - **Social login + 2FA**: simulated Google callback through `pre_social_login`, asserts `ImmediateHttpResponse` with the redirect URL.
    - **Social login + tenant 2FA forced**: same simulation, redirect URL has `setup_token` param.

### Frontend

11. **Dependencies** (`frontend/package.json`, pinned):
    ```
    "qrcode.react": "4.2.0"
    ```
    ~10kb, renders SVG locally from the `otpauth://` URI; nothing leaves the SPA.

12. **`AuthUser`** unchanged — 2FA state is fetched on demand from the status endpoint to keep the `_user_payload` lean. The status helper caches in zustand if needed.

13. **`lib/twoFactor.ts`** (new):
    - `setupTwoFactor()` → `{ otpauth_uri }`
    - `confirmTwoFactor(code)` → `{ recovery_codes }`
    - `disableTwoFactor({ current_password, code })` → void
    - `getTwoFactorStatus()` → `{ enabled, recovery_codes_remaining }`
    - `regenerateRecoveryCodes(current_password)` → `{ recovery_codes }`
    - `loginWithOtp({ otp_token, code })` → `AuthUser` (same shape as `login`)

14. **ProfilePage Security card** — new sub-section "Two-factor authentication":
    - Loads status on mount.
    - If disabled: "Enable" button → opens `<Setup2FAModal>`.
    - If enabled: "Disable" button + "Regenerate recovery codes" link + "Recovery codes remaining: N" indicator.
    - When `tenant.require_2fa=True` and the user has 2FA on: show a small badge "Required by tenant" so the user knows why they can't disable from the SPA. (Disable still works via Django staff if needed; from `/profile` they can't disable.)
    - When `tenant.require_2fa=True` and 2FA off: this state is impossible because the gate forces setup on next login. Document but don't render special UI.

15. **`<Setup2FAModal>`** (URL-driven `?modal=setup-2fa`):
    - Step 1: backend `setup`, render the QR code via `qrcode.react`, instructions ("scan with your authenticator app"). Confirm code input below.
    - Step 2: on confirm success, switch to "Save your recovery codes" step. Show 10 codes in monospace, "Download .txt" button (client-side blob), strong copy: "These are your only way back in if you lose your phone. Save them now — they won't be shown again."
    - Step 3: "Done" button (closes the modal). Disables the "Done" button until the user confirms via checkbox "I saved the codes".

16. **`<Disable2FAModal>`** (URL-driven `?modal=disable-2fa`):
    - Form: current_password + 6-digit code (with the standard "1 2 3 4 5 6" segmented input or just one numeric field — I'll use a single numeric).
    - On confirm: call disable, refresh status, close.

17. **LoginPage**:
    - On 200 with the existing payload → existing behavior (set user, navigate).
    - On 200 with `requires_otp: true` → switch the form to a single 6-digit input + a "Use a recovery code instead" link (which switches the input to a 10-char text). Submit to `loginWithOtp`. On success → set user, navigate. On 401 → "Invalid code, please try again".
    - On 200 with `requires_2fa_setup: true` → mount the forced setup flow (`<Setup2FAModal>` in fullscreen blocking mode using the `setup_token`). On confirm + recovery-code download, complete with the same token (the confirm endpoint creates the device and lets us call login normally).
    - **Query param entry points** (from social adapter redirects): on mount, if URL contains `?otp_token=…` → enter OTP step using that token. If `?setup_token=…` → enter forced setup step.
    - Keep the existing axes 429 handling.

18. **Tenant `require_2fa` toggle in `/settings`**:
    - Workspace tab gains a new switch "Require two-factor authentication for all members of this tenant", gated by `is_tenant_owner` (workspace admin / editor / viewer don't see it).
    - Toggle persists via PATCH on the tenant (extend the existing tenant serializer or add a dedicated endpoint). Optimistic UI + toast.
    - Brief help text: "When enabled, every user in this tenant is forced to set up 2FA at next login. They can keep using their account once enrolled."

### i18n

19. New keys under `profile.twoFactor.*`, `auth.login.otp*`, `auth.login.forcedSetup.*`, and `settings.tenant.require2fa.*` in en + es. Detailed breakdown in the implementation step itself; expect ~30 keys total.

### Documentation

20. **ARCHITECTURE.md** — short subsection "Two-factor authentication": library choice, device tables, hijack bypass note, staff rescue path via `/admin/otp_totp/totpdevice/`, AND the three enforcement levels (individual / tenant / platform) with the `Tenant.require_2fa` flag.

## Files to create / modify

**New:**
- `backend/api/views_2fa.py` (5 endpoints)
- `backend/api/tests/test_2fa_api.py` (~14 tests)
- `frontend/src/lib/twoFactor.ts`
- `frontend/src/components/profile/Setup2FAModal.tsx`
- `frontend/src/components/profile/Disable2FAModal.tsx`
- `docs/plans/86c9purj3.md` (this file)

**Modified:**
- `backend/requirements.txt` — pin `django-otp==1.6.1`, `qrcode==8.2`.
- `backend/config/settings.py` — `INSTALLED_APPS` (+3 entries).
- `backend/api/urls.py` — register 6 new routes.
- `backend/api/views_auth.py` — `login_view` 2FA + tenant-enforcement gate; `LoginResponse` schema.
- `backend/accounts/adapter.py` — `pre_social_login` 2FA gate.
- `backend/tenants/models.py` — `Tenant.require_2fa` field.
- `backend/tenants/admin.py` — surface the new field in `TenantAdmin`.
- `backend/api/serializers.py` — extend `WorkspaceSerializer` (or whatever exposes tenant) with `require_2fa` (read+write for tenant owner).
- `frontend/package.json` — pin `qrcode.react==4.2.0`.
- `frontend/src/pages/settings/ProfilePage.tsx` — Two-factor sub-section.
- `frontend/src/pages/settings/SettingsPage.tsx` — `Require 2FA` toggle for tenant owner.
- `frontend/src/pages/LoginPage.tsx` — OTP step + forced setup step + URL-param entry from social redirects.
- `frontend/src/i18n/locales/en.json`, `es.json` — new keys.
- `docs/ARCHITECTURE.md` — 2FA subsection with 3 enforcement levels.

## Dependencies

- `django-otp==1.6.1` (~25kb, includes TOTP plugin and StaticDevice for recovery codes)
- `qrcode==8.2` (server-side QR fallback if needed; primary QR rendering is client-side via `qrcode.react`)
- `qrcode.react==4.2.0` (frontend, ~10kb)

## Risks / Considerations

- **Account lockout if user loses phone AND recovery codes**: support escalation. Django staff disable via `/admin/otp_totp/totpdevice/` (django-otp ships an admin page out of the box). Document in ARCHITECTURE.md.
- **Time skew**: TOTP windows are 30s; django-otp tolerates ±1 step (`tolerance=1`) by default. Fine for ~99% of devices.
- **Recovery codes returned ONCE**: standard pattern. After confirm/regenerate, the user can never retrieve them — they regenerate. Documented in copy.
- **otp_token is a session-binding token, not a real auth credential**: signed with the project's SECRET_KEY, scoped to the user, 15-min TTL. If SECRET_KEY rotates, in-flight tokens become invalid (acceptable; users redo login).
- **Schema fuzziness**: the `LoginResponse` becomes a soft union (existing fields optional + 2 new optional). Drf-spectacular's `PolymorphicProxySerializer` would be cleaner but adds complexity; soft union is acceptable for v1.
- **Allauth social login**: Google login goes through allauth's adapter, not our `login_view`. **Out of scope for v1** — Google users skip 2FA. If we want 2FA for social logins, we hook into `social_account_added` / `pre_social_login` adapter methods. Documented as a follow-up.
- **Existing axes integration**: making OTP failures count toward the same lockout budget as password failures is intentional — an attacker who's at attempts 4-of-5 on passwords shouldn't get a fresh budget by pivoting to OTP guesses.
- **Tests for QR rendering**: client-side; SPA test would need `qrcode.react` to mount. Skipped at unit level; visual smoke covered by manual test plan.

## Acceptance criteria

- [ ] Decisions A–F locked at the top of the plan and reflected in the code.
- [ ] User can enable 2FA from `/profile`, see QR, confirm, save 10 recovery codes (shown ONCE).
- [ ] Login asks for OTP when 2FA is enabled; rejects invalid codes; accepts valid TOTP and valid recovery codes (single-use).
- [ ] User can regenerate codes (with password re-auth); old codes immediately invalid.
- [ ] User can disable 2FA (with password + code).
- [ ] Hijack acquire of a 2FA-enabled user does NOT prompt for OTP (covered by test).
- [ ] OTP endpoint participates in axes lockout budget — 5 failed attempts of (password OR otp) lock out for 30 min.
- [ ] Backend test suite green (~14 new tests).
- [ ] Frontend `pnpm tsc -b --noEmit` and `pnpm lint` green.
- [ ] All new i18n keys exist in both en.json and es.json.
- [ ] `ARCHITECTURE.md` has a "Two-factor authentication" subsection.
