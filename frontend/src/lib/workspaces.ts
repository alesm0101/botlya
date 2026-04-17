import { apiFetch } from './api'

export interface Workspace {
  id: number
  tenant: number
  name: string
  slug: string
  active: boolean
  default_locale: string
  supported_locales: string[]
  created_at: string
  updated_at: string
}

export async function listWorkspaces(): Promise<Workspace[]> {
  return apiFetch<Workspace[]>('/workspaces/')
}

export async function activateWorkspace(id: number): Promise<Workspace> {
  return apiFetch<Workspace>(`/workspaces/${id}/activate/`, { method: 'POST' })
}

export async function updateWorkspace(
  id: number,
  data: Partial<Pick<Workspace, 'default_locale' | 'supported_locales'>>,
): Promise<Workspace> {
  return apiFetch<Workspace>(`/workspaces/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}
