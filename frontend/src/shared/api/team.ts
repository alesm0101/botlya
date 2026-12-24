import { apiFetch } from './client'
import type { AuthUser } from './auth'

type Role = 'admin' | 'editor' | 'viewer'
type InviteStatus = 'pending' | 'accepted' | 'revoked' | 'expired'

interface Membership {
  workspace_id: string
  workspace_name: string
  role: Role
}

export interface Member {
  id: string
  public_id: string
  email: string
  /** Optional display handle; `""` when unset. */
  username: string
  first_name: string
  last_name: string
  is_tenant_owner: boolean
  /** Platform staff/superuser account: only superusers may edit/remove it. */
  is_protected: boolean
  is_active: boolean
  last_login: string | null
  memberships: Membership[]
}

interface InviteWorkspaceRole {
  workspace_id: string
  workspace_name: string
  role: Role
}

export interface Invite {
  id: string
  email: string
  is_tenant_owner: boolean
  invited_by_email: string | null
  workspace_roles: InviteWorkspaceRole[]
  expires_at: string
  status: InviteStatus
  created_at: string
}

export interface CreateInvitePayload {
  email: string
  is_tenant_owner?: boolean
  memberships: { workspace_id: string; role: Role }[]
  /** Re-authentication for owner invites (see `useStepUp`). */
  current_password?: string
}

export interface UpdateMemberPayload {
  is_tenant_owner?: boolean
  memberships?: { workspace_id: string; role: Role }[]
  /** Re-authentication when `is_tenant_owner` changes. */
  current_password?: string
}

export type AcceptInviteResult =
  | { user: AuthUser }
  | { requires_2fa_setup: true; setup_token: string; pending_invite?: boolean }

export async function listMembers(scope?: { workspace?: string }): Promise<Member[]> {
  const qs = scope?.workspace ? `?workspace=${encodeURIComponent(scope.workspace)}` : ''
  return apiFetch<Member[]>(`/team/members/${qs}`)
}

export async function updateMember(userId: string, payload: UpdateMemberPayload): Promise<Member> {
  return apiFetch<Member>(`/team/members/${userId}/`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

/** `currentPassword`: re-authentication, needed when removing an owner. */
export async function removeMember(
  userId: string, scope?: { workspace?: string }, currentPassword?: string,
): Promise<void> {
  const qs = scope?.workspace ? `?workspace=${encodeURIComponent(scope.workspace)}` : ''
  await apiFetch<void>(`/team/members/${userId}/delete/${qs}`, {
    method: 'DELETE',
    ...(currentPassword !== undefined ? { body: JSON.stringify({ current_password: currentPassword }) } : {}),
  })
}

export async function listInvites(scope?: { workspace?: string }): Promise<Invite[]> {
  const qs = scope?.workspace ? `?workspace=${encodeURIComponent(scope.workspace)}` : ''
  return apiFetch<Invite[]>(`/team/invites/${qs}`)
}

export async function createInvite(payload: CreateInvitePayload): Promise<Invite> {
  return apiFetch<Invite>('/team/invites/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** `currentPassword`: re-authentication, needed for owner invites. */
export async function resendInvite(inviteId: string, currentPassword?: string): Promise<Invite> {
  return apiFetch<Invite>(`/team/invites/${inviteId}/resend/`, {
    method: 'POST',
    ...(currentPassword !== undefined ? { body: JSON.stringify({ current_password: currentPassword }) } : {}),
  })
}

export async function revokeInvite(inviteId: string): Promise<void> {
  await apiFetch<void>(`/team/invites/${inviteId}/`, { method: 'DELETE' })
}

export async function acceptInvite(payload: {
  token?: string
  continuation?: string
  first_name?: string
  last_name?: string
  password?: string
}): Promise<AcceptInviteResult> {
  return apiFetch<AcceptInviteResult>('/team/accept-invite/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** Exchange a raw invite token for a one-shot continuation id. The SPA
 *  uses this when an existing-account invite needs to bounce through
 *  /login: instead of carrying the raw token in `?next=`, we carry the
 *  opaque continuation id so the token never lands in browser history,
 *  Referer headers, or proxy access logs of the login page. */
export async function createInviteContinuation(token: string): Promise<{ continuation_id: string }> {
  return apiFetch<{ continuation_id: string }>('/team/invite-continuation/', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}

// --- Pending-invite 2FA flow (deferred user creation) ---

/** Step 1 of the deferred-creation flow: ask the server for a TOTP
 *  secret bound to the pending setup_token, returns the otpauth URI
 *  for QR rendering. The User still doesn't exist server-side at this
 *  point. */
export async function setupPendingInvite2FA(setupToken: string): Promise<{ otpauth_uri: string }> {
  return apiFetch<{ otpauth_uri: string }>('/team/pending-invite/2fa-setup/', {
    method: 'POST',
    body: JSON.stringify({ setup_token: setupToken }),
  })
}

/** Step 2: verify the code, atomically create the User + confirmed
 *  TOTPDevice + recovery codes, mark the invite accepted, and log in. */
export async function confirmPendingInvite2FA(setupToken: string, code: string): Promise<{
  recovery_codes: string[]
  user: AuthUser
}> {
  return apiFetch<{ recovery_codes: string[]; user: AuthUser }>('/team/pending-invite/2fa-confirm/', {
    method: 'POST',
    body: JSON.stringify({ setup_token: setupToken, code }),
  })
}
