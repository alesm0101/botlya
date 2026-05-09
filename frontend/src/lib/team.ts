import { apiFetch } from './api'
import type { AuthUser } from './auth'

export type Role = 'admin' | 'editor' | 'viewer'
export type InviteStatus = 'pending' | 'accepted' | 'revoked' | 'expired'

export interface Membership {
  workspace_id: string
  workspace_name: string
  role: Role
}

export interface Member {
  id: string
  public_id: string
  email: string
  first_name: string
  last_name: string
  is_tenant_owner: boolean
  is_active: boolean
  last_login: string | null
  memberships: Membership[]
}

export interface InviteWorkspaceRole {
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
}

export interface UpdateMemberPayload {
  is_tenant_owner?: boolean
  memberships?: { workspace_id: string; role: Role }[]
}

export type AcceptInviteResult =
  | { user: AuthUser }
  | { requires_2fa_setup: true; setup_token: string }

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

export async function removeMember(userId: string, scope?: { workspace?: string }): Promise<void> {
  const qs = scope?.workspace ? `?workspace=${encodeURIComponent(scope.workspace)}` : ''
  await apiFetch<void>(`/team/members/${userId}/delete/${qs}`, { method: 'DELETE' })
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

export async function resendInvite(inviteId: string): Promise<Invite> {
  return apiFetch<Invite>(`/team/invites/${inviteId}/resend/`, { method: 'POST' })
}

export async function revokeInvite(inviteId: string): Promise<void> {
  await apiFetch<void>(`/team/invites/${inviteId}/`, { method: 'DELETE' })
}

export async function acceptInvite(payload: {
  token: string
  first_name?: string
  last_name?: string
  password?: string
}): Promise<AcceptInviteResult> {
  return apiFetch<AcceptInviteResult>('/team/accept-invite/', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
