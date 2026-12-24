import { apiFetch } from './client'

// ----- Types -----

export type WorkspaceRole = 'admin' | 'editor' | 'viewer'

export interface AuthUser {
  id: string
  /** Stable, public-facing customer identifier (e.g. `BTL-A4F7B2`).
   *  System-generated, immutable, safe to display in /profile, share with
   *  support, or use as a key in external integrations. */
  public_id: string
  /** Optional display handle; `""` when unset. Never an auth identifier
   *  (login is by `email`), so always read it with a fallback. */
  username: string
  email: string
  first_name: string
  last_name: string
  /** ISO timestamp; never null (set at create time by Django). */
  date_joined: string
  /** ISO timestamp of the most recent successful login; null for accounts that never logged in. */
  last_login: string | null
  /** Role for the *currently active* workspace (per WorkspaceMembership). null when the user has no membership in the active workspace. */
  role: WorkspaceRole | null
  /** Cross-workspace authority within the tenant: create/delete workspaces, billing, invite users. */
  is_tenant_owner: boolean
  /** Django platform staff. Surfaces here so the SPA can grant god-mode + show the StaffBanner. */
  is_staff: boolean
  /** Superusers alone manage identity (email, password) and ownership. */
  is_superuser: boolean
  /** True when the active session is impersonating this user via django-hijack. */
  is_hijacked: boolean
  /** Original (staff) user that initiated the impersonation. Null outside hijack sessions. */
  hijacker_id: string | null
  hijacker_email: string | null
  tenant_id: string | null
  tenant_name: string | null
  tenant_slug: string | null
  /** Stable, public-facing tenant identifier (e.g. `BTL-T-A4F7B2`). Shown in /settings as
   *  "Customer number" — the billing/account-level ID, distinct from `public_id`
   *  (the per-user identifier). Null when the user has no tenant. */
  tenant_public_id: string | null
  /** Full list of tenants the user belongs to, derived from `TenantMembership`.
   *  One entry per `(user, tenant)` row. Empty for platform staff with no memberships.
   *  Used by the SPA tenant switcher to let multi-tenant users jump between tenants
   *  (each switch activates the first available workspace of the target tenant). */
  tenants: Array<{
    id: string
    name: string
    slug: string
    public_id: string
    is_owner: boolean
  }>
  /** True when the tenant owner has enforced 2FA for all members. The
   *  SettingsPage shows the toggle to flip this; non-owners get a read
   *  reflection here. False when the user has no tenant. */
  tenant_require_2fa: boolean
  /** Currently selected workspace (UI session state — not a permission). Permissions live per-workspace via WorkspaceMembership. */
  active_workspace_id: string | null
  active_workspace_name: string | null
  active_workspace_slug: string | null
  ui_locale: string | null
  /** UI color scheme preference. Persisted server-side; localStorage is just a
   *  pre-auth cache. On login, the server value wins and overwrites localStorage. */
  theme: 'system' | 'light' | 'dark'
  has_password: boolean
  /** Days a soft-deleted row stays in trash before purge_deleted hard-deletes it.
   *  Mirrored from settings.PURGE_RETENTION_DAYS so the UI countdown stays in
   *  sync with the actual policy. */
  purge_retention_days: number
}

export interface LoginPayload {
  email: string
  password: string
  remember?: boolean
}

export interface ForgotPasswordPayload {
  email: string
}

export interface ResetPasswordPayload {
  uid: string
  token: string
  new_password: string
}

export interface UpdateMePayload {
  first_name?: string
  last_name?: string
}

export interface ChangePasswordPayload {
  /** Required when the user already has a password. Omitted for social-only users setting one for the first time. */
  current_password?: string
  new_password: string
  confirm_password: string
}

interface DetailResponse {
  detail: string
}

/** Response from POST /auth/login/. Three branches:
 *  - Full AuthUser → password OK, no 2FA, session created.
 *  - { requires_otp, otp_token } → password OK, 2FA enabled, second step required.
 *  - { requires_2fa_setup, setup_token } → password OK, tenant requires 2FA but
 *    user hasn't enrolled yet; force enrollment before completing login.
 *  Discriminated by the presence of `requires_otp` / `requires_2fa_setup`. */
export type LoginResult =
  | AuthUser
  | { requires_otp: true; otp_token: string }
  | { requires_2fa_setup: true; setup_token: string }

export function isOtpChallenge(r: LoginResult): r is { requires_otp: true; otp_token: string } {
  return (r as { requires_otp?: boolean }).requires_otp === true
}

export function isForcedSetup(r: LoginResult): r is { requires_2fa_setup: true; setup_token: string } {
  return (r as { requires_2fa_setup?: boolean }).requires_2fa_setup === true
}

// ----- API calls -----

export async function login(payload: LoginPayload): Promise<LoginResult> {
  return apiFetch<LoginResult>('/auth/login/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function logout(): Promise<DetailResponse> {
  return apiFetch<DetailResponse>('/auth/logout/', { method: 'POST' })
}

export async function fetchMe(): Promise<AuthUser> {
  return apiFetch<AuthUser>('/auth/me/')
}

export async function forgotPassword(payload: ForgotPasswordPayload): Promise<DetailResponse> {
  return apiFetch<DetailResponse>('/auth/forgot-password/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateUiLocale(ui_locale: string): Promise<{ ui_locale: string }> {
  return apiFetch<{ ui_locale: string }>('/auth/locale/', {
    method: 'PATCH',
    body: JSON.stringify({ ui_locale }),
  })
}

export async function updateTheme(theme: 'system' | 'light' | 'dark'): Promise<{ theme: string }> {
  return apiFetch<{ theme: string }>('/auth/theme/', {
    method: 'PATCH',
    body: JSON.stringify({ theme }),
  })
}

export async function resetPassword(payload: ResetPasswordPayload): Promise<DetailResponse> {
  return apiFetch<DetailResponse>('/auth/reset-password/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateMe(payload: UpdateMePayload): Promise<AuthUser> {
  return apiFetch<AuthUser>('/auth/me/', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function changePassword(payload: ChangePasswordPayload): Promise<DetailResponse> {
  return apiFetch<DetailResponse>('/auth/change-password/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ----- Email change (verification flow) -----

export interface RequestEmailChangePayload {
  /** Required when the account has a password. */
  current_password?: string
  /** Required when 2FA is on. */
  otp_code?: string
  new_email: string
}

export interface RequestEmailChangeResponse {
  detail: string
  pending_email: string
}

export interface PendingEmailResponse {
  pending_email: string | null
  sent_at: string | null
}

export interface ConfirmEmailResponse {
  detail: string
  email: string
}

export async function requestEmailChange(
  payload: RequestEmailChangePayload,
): Promise<RequestEmailChangeResponse> {
  return apiFetch<RequestEmailChangeResponse>('/auth/me/email/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchPendingEmail(): Promise<PendingEmailResponse> {
  return apiFetch<PendingEmailResponse>('/auth/me/email/pending/')
}

export async function cancelPendingEmail(): Promise<void> {
  await apiFetch<void>('/auth/me/email/pending/', { method: 'DELETE' })
}

export async function resendEmailConfirmation(): Promise<DetailResponse> {
  return apiFetch<DetailResponse>('/auth/me/email/resend/', { method: 'POST' })
}

export async function confirmEmailChange(key: string): Promise<ConfirmEmailResponse> {
  return apiFetch<ConfirmEmailResponse>(`/auth/email/confirm/${encodeURIComponent(key)}/`, {
    method: 'POST',
  })
}
