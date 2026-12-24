import { apiFetch } from '@/shared/api/client'
import type { AuthUser } from '@/shared/api/auth'

export interface SetupResponse {
  otpauth_uri: string
}

export interface ConfirmResponse {
  /** Absent when `code` is `staff_2fa_email_sent` (HTTP 202): a staff /
   *  superuser's first device is activated from an emailed link. */
  recovery_codes?: string[]
  code?: 'staff_2fa_email_sent'
  /** Present ONLY when the user enrolled via the forced-setup flow
   *  (`X-Setup-Token` header). The backend completes the login in the
   *  same response, so the SPA can call `finalizeLogin(user)` directly
   *  instead of asking for the password again. Absent for the regular
   *  opt-in flow where the user already has a session. */
  user?: AuthUser
}

export interface StatusResponse {
  enabled: boolean
  recovery_codes_remaining: number
  tenant_required: boolean
  /** Platform staff must keep 2FA (STAFF_REQUIRE_2FA). */
  staff_required: boolean
}

export async function getTwoFactorStatus(): Promise<StatusResponse> {
  return apiFetch<StatusResponse>('/auth/me/2fa/status/')
}

export async function setupTwoFactor(setupToken?: string): Promise<SetupResponse> {
  return apiFetch<SetupResponse>('/auth/me/2fa/setup/', {
    method: 'POST',
    headers: setupToken ? { 'X-Setup-Token': setupToken } : undefined,
  })
}

/** `currentPassword`: re-authentication when confirming from a session
 *  (not needed with a setup token). */
export async function confirmTwoFactor(
  code: string, setupToken?: string, currentPassword?: string,
): Promise<ConfirmResponse> {
  return apiFetch<ConfirmResponse>('/auth/me/2fa/confirm/', {
    method: 'POST',
    body: JSON.stringify({ code, ...(currentPassword !== undefined ? { current_password: currentPassword } : {}) }),
    headers: setupToken ? { 'X-Setup-Token': setupToken } : undefined,
  })
}

export async function disableTwoFactor(payload: {
  current_password: string
  code: string
}): Promise<void> {
  await apiFetch<void>('/auth/me/2fa/disable/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** Needs a code from the authenticator app, plus the password when the
 *  account has one. */
export async function regenerateRecoveryCodes(payload: {
  code: string
  current_password?: string
}): Promise<{ recovery_codes: string[] }> {
  return apiFetch<{ recovery_codes: string[] }>('/auth/me/2fa/regenerate-codes/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function loginWithOtp(payload: {
  otp_token: string
  code: string
}): Promise<AuthUser> {
  return apiFetch<AuthUser>('/auth/login/otp/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export interface ActivationPreview {
  email: string
  /** Unix seconds when the setup was made. */
  requested_at: number | null
  ip: string
  user_agent: string
}

/** Validate an activation link without activating (shows where the setup
 *  came from). */
export async function previewTwoFactorActivation(token: string): Promise<ActivationPreview> {
  return apiFetch<ActivationPreview>('/auth/2fa/activate/', {
    method: 'POST',
    body: JSON.stringify({ token, preview: true }),
  })
}

export async function activateTwoFactor(token: string): Promise<{ recovery_codes: string[] }> {
  return apiFetch<{ recovery_codes: string[] }>('/auth/2fa/activate/', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}

/** `currentPassword`: re-authentication, needed to turn the requirement off. */
export async function updateTenantRequire2fa(
  value: boolean, currentPassword?: string,
): Promise<{ require_2fa: boolean }> {
  return apiFetch<{ require_2fa: boolean }>('/auth/me/tenant/require-2fa/', {
    method: 'PATCH',
    body: JSON.stringify({ require_2fa: value, ...(currentPassword !== undefined ? { current_password: currentPassword } : {}) }),
  })
}
