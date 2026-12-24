import { apiFetch } from './client'
import type { AuthUser } from './auth'

export interface Workspace {
  id: string
  tenant: string
  tenant_slug: string
  tenant_name: string
  name: string
  slug: string
  active: boolean
  default_locale: string
  supported_locales: string[]
  locales_with_content: string[]
  created_at: string
  updated_at: string
  deleted_at: string | null
}

/** Successful activation: the new active workspace + the refreshed user
 *  payload (with the resolved tenant context). */
export interface ActivateWorkspaceOk {
  workspace: Workspace
  user: AuthUser
}

/** 2FA enrollment challenge. Returned by the backend with HTTP 202 when
 *  the target workspace's tenant has `require_2fa=True` and the user
 *  has no confirmed TOTP device — the activation is NOT applied; the
 *  caller must drive the setup flow and re-activate afterwards.
 *  `setup_token` is only present on unauthenticated paths (login /
 *  accept-invite); when activate is called from a logged-in session
 *  the token is omitted because `/auth/me/2fa/setup/` covers the
 *  same enrollment without it. */
export interface ActivateWorkspaceRequires2FASetup {
  requires_2fa_setup: true
  setup_token?: string
}

export type ActivateWorkspaceResponse =
  | ActivateWorkspaceOk
  | ActivateWorkspaceRequires2FASetup

export function isActivateRequires2FASetup(
  r: ActivateWorkspaceResponse,
): r is ActivateWorkspaceRequires2FASetup {
  return (r as ActivateWorkspaceRequires2FASetup).requires_2fa_setup === true
}

export async function listWorkspaces(): Promise<Workspace[]> {
  return apiFetch<Workspace[]>('/workspaces/')
}

export async function getWorkspace(id: string): Promise<Workspace> {
  return apiFetch<Workspace>(`/workspaces/${id}/`)
}

export async function createWorkspace(
  data: { name: string; tenant?: string },
): Promise<Workspace> {
  return apiFetch<Workspace>('/workspaces/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function activateWorkspace(id: string): Promise<ActivateWorkspaceResponse> {
  return apiFetch<ActivateWorkspaceResponse>(`/workspaces/${id}/activate/`, { method: 'POST' })
}

export async function updateWorkspace(
  id: string,
  data: Partial<Pick<Workspace, 'name' | 'slug' | 'active' | 'default_locale' | 'supported_locales'>>,
): Promise<Workspace> {
  return apiFetch<Workspace>(`/workspaces/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteWorkspace(id: string): Promise<void> {
  await apiFetch<void>(`/workspaces/${id}/`, { method: 'DELETE' })
}

export async function listWorkspacesTrash(): Promise<Workspace[]> {
  return apiFetch<Workspace[]>('/workspaces/trash/')
}

export async function listInactiveWorkspaces(): Promise<Workspace[]> {
  return apiFetch<Workspace[]>('/workspaces/inactive/')
}

export async function restoreWorkspace(id: string): Promise<Workspace> {
  return apiFetch<Workspace>(`/workspaces/${id}/restore/`, { method: 'POST' })
}

export async function permanentlyDeleteWorkspace(id: string): Promise<void> {
  await apiFetch<void>(`/workspaces/${id}/permanent/`, { method: 'DELETE' })
}
