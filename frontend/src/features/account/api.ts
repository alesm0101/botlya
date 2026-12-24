import { apiFetch } from '@/shared/api/client'

export interface MySession {
  id: string
  user_agent: string
  ip_address: string | null
  created_at: string
  last_activity_at: string
  is_current: boolean
}

interface ListSessionsResponse {
  results: MySession[]
}

export async function listMySessions(): Promise<MySession[]> {
  const res = await apiFetch<ListSessionsResponse>('/auth/me/sessions/')
  return res.results
}

export async function revokeSession(id: string): Promise<void> {
  await apiFetch<void>(`/auth/me/sessions/${id}/`, { method: 'DELETE' })
}

export async function revokeOtherSessions(): Promise<{ revoked: number }> {
  return apiFetch<{ revoked: number }>('/auth/me/sessions/revoke-others/', {
    method: 'POST',
  })
}
