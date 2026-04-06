const API_BASE = '/api'

let csrfToken: string | null = null

async function getCsrfToken(): Promise<string> {
  if (csrfToken) return csrfToken
  const res = await fetch(`${API_BASE}/auth/csrf/`, { credentials: 'include' })
  const data = await res.json()
  csrfToken = data.csrfToken
  return csrfToken!
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  }

  if (options.method && options.method !== 'GET') {
    headers['X-CSRFToken'] = await getCsrfToken()
  }

  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...options,
    headers,
  })

  if (!res.ok) {
    const error = await res.json().catch(() => ({ detail: 'An error occurred' }))
    throw { status: res.status, ...error }
  }

  if (res.status === 204) return undefined as T
  return res.json()
}
