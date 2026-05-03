import { apiFetch } from './api'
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
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface ActivateWorkspaceResponse {
  workspace: Workspace
  user: AuthUser
}

export async function listWorkspaces(): Promise<Workspace[]> {
  return apiFetch<Workspace[]>('/workspaces/')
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
