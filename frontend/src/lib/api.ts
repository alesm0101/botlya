const API_BASE = '/api'

async function getCsrfToken(): Promise<string> {
  const res = await fetch(`${API_BASE}/auth/csrf/`, { credentials: 'include' })
  const data = await res.json()
  return data.csrfToken
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const isFormData = options.body instanceof FormData
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  }

  // Let the browser set Content-Type with the correct boundary for FormData.
  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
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
