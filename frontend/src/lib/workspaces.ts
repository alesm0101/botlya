import { apiFetch } from './api'
import type { AuthUser } from './auth'

export interface Workspace {
  id: string
  tenant: string
  name: string
  slug: string
  active: boolean
  default_locale: string
  supported_locales: string[]
  created_at: string
  updated_at: string
}

export interface ActivateWorkspaceResponse {
  workspace: Workspace
  user: AuthUser
}

export async function listWorkspaces(): Promise<Workspace[]> {
  return apiFetch<Workspace[]>('/workspaces/')
}

export async function createWorkspace(data: { name: string }): Promise<Workspace> {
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
  data: Partial<Pick<Workspace, 'default_locale' | 'supported_locales'>>,
): Promise<Workspace> {
  return apiFetch<Workspace>(`/workspaces/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}
