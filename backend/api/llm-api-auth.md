# Auth & 2FA API

Session cookie auth. Every anonymous POST below (login, login OTP, forgot /
reset password, email confirm, 2FA activate, invite accept / 2FA steps)
requires the CSRF token: GET `/api/auth/csrf/` → send `X-CSRFToken`
(`403 {"code": "csrf_failed"}` otherwise). Errors carry a stable `code`.

## Login
### GET /api/auth/csrf/
- `{"csrfToken": "..."}` and sets the `csrftoken` cookie.

### POST /api/auth/login/
- Body `{email, password, remember?}`. Email is NFKC-normalized + lowercased.
- 200 user payload (see /me) **or** `{requires_otp, otp_token}` (2FA on) **or**
  `{requires_2fa_setup, setup_token}` (tenant / staff policy requires enrolling).
- 400 `required`; 401 `invalid_credentials`; 429 `locked` (django-axes, 5 fails / 30 min
  per email+IP); 403 `hijacked_session`.

### POST /api/auth/login/otp/
- Body `{otp_token, code}` (6-digit TOTP or 10-char recovery code). Tokens are
  single-use, 15 min TTL. 200 user payload (session OTP-verified);
  400 `token_invalid`; 401 `invalid_otp`; 429 `locked`.
- Google login redirects to `/login#otp_token=…` / `/login#setup_token=…`
  (URL fragment, never a query string).

### GET /api/auth/me/
- User payload: `id, public_id, username, email, first_name, last_name, role,
  is_tenant_owner, is_staff, is_superuser, tenant_*, tenants[], active_workspace_*,
  ui_locale, theme, has_password, purge_retention_days, is_hijacked, hijacker_*`.

## Re-authentication rule (every sensitive action in a session)
Email change, activating 2FA from a session (`/confirm/`), 2FA disable,
recovery-code regeneration, setting a first password and ownership-level
changes (team owner invites / promotion / removal, turning a tenant's 2FA
requirement off) — `api.reauth.step_up`:
- account **with** a password → `current_password` every time;
- account **without** one → a login in the last 10 minutes every time
  (403 `reauth_required`) — a 2FA code never replaces it;
- plus a code from the authenticator where noted (`otp_code` / `code`).
Wrong passwords / codes count toward the axes lockout (429 `locked`).
Errors: 400 `required` (`current_password` / `otp_code`), 400
`current_password_invalid`, 400 `invalid_otp`, 403 `reauth_required`.
Not covered on purpose: sign out other sessions (the victim's way to kick an
attacker out).

## 2FA (`/api/auth/me/2fa/…`)
- `setup/` POST → `{otpauth_uri}` (session, or `X-Setup-Token` header during forced setup).
  Only generates a pending secret: no re-authentication. 400 `two_factor_already_enabled`;
  429 `activation_limit` (staff/superuser: 5 setups per hour).
- `confirm/` POST `{code, current_password?}` — from a session the rule above applies
  (not with `X-Setup-Token`); 400 `setup_not_started` if `/setup/` wasn't called → 200 `{recovery_codes, user?}` (`user` when the setup token
  completed the login). **Staff / superuser first device:** 202
  `{"code": "staff_2fa_email_sent"}` — the device stays pending and a link
  `/2fa/activate#token=…` (30 min) is emailed; no login. 400 `invalid_otp` / `token_invalid`.
- `status/` GET → `{enabled, recovery_codes_remaining, tenant_required, staff_required}`.
- `disable/` POST `{current_password?, code}` → 204; 400 `staff_2fa_required`,
  `tenant_2fa_required`, `two_factor_not_enabled`, `required`, `current_password_invalid`,
  `invalid_otp`; 403 `reauth_required`; 429 `locked`.
- `regenerate-codes/` POST `{current_password?, code}` (`code` = authenticator TOTP, not a
  recovery code) → `{recovery_codes}`; 400 `two_factor_not_enabled`, `required`,
  `current_password_invalid`, `invalid_otp`; 403 `reauth_required`; 429 `locked`.

### POST /api/auth/2fa/activate/
- Body `{token, preview?}` from the emailed link. `preview: true` only validates
  it and returns `{email, requested_at, ip, user_agent}` (where the setup came
  from — the page activates on an explicit click, so mail scanners opening the
  link activate nothing). Without `preview`: 200 `{recovery_codes}` (device
  active; the user then logs in again with their code). 400 `token_invalid`
  (bad, expired, used, superseded by a newer setup, or the user already has an
  active authenticator). Confirm answers 429 `activation_limit` after 3
  activation emails per hour.

## Email change
### POST /api/auth/me/email/
- Body `{new_email, current_password?, otp_code?}`. Re-authentication:
  the rule above, with `otp_code` (TOTP or a recovery code) when 2FA is on.
  The new address is validated first, so a typo doesn't spend a recovery
  code. 202 `{pending_email}`; 403 `reauth_required`. After confirmation the
  old address gets a notice.
- 400 `required`, `current_password_invalid`, `invalid_otp`, `email_invalid`,
  `email_non_ascii`, `email_unchanged`, `email_in_use`; 429 `locked`.
### GET/DELETE /api/auth/me/email/pending/ · POST …/resend/
### POST /api/auth/email/confirm/<key>/
- Confirms the change: the address becomes the verified primary, other users'
  unverified claims on it are deleted, the user's Google links are removed and
  their other sessions ended. A link works once. 400 `invalid` (also used or
  inactive account) / `expired`; 409 `email_in_use`.

## Password
- `POST /api/auth/forgot-password/` `{email}` → always 200 (no enumeration).
- `POST /api/auth/reset-password/` `{uid, token, new_password}`.
- `POST /api/auth/change-password/` `{current_password, new_password, confirm_password}`;
  400 `current_password_invalid`; 429 `locked`. Setting the *first* password
  (account without one) needs a login in the last 10 minutes (403 `reauth_required`).
- Session-authenticated endpoints answer CSRF failures as 403 `csrf_failed` too.
