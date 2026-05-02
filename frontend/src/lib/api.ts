import i18n from '@/i18n'

const API_BASE = '/api'

// DRF returns this exact English string for any unhelpful PermissionDenied()
// without an explicit message. It tells the user *nothing* about what they
// tried to do, and ignores the active locale. We catch it here and swap in
// a translated, slightly more useful message before the error reaches the
// component-level toast/alert handlers.
const DRF_GENERIC_FORBIDDEN = 'You do not have permission to perform this action.'

function localizeError(status: number, detail: string | undefined): string | undefined {
  if (status === 403 && detail === DRF_GENERIC_FORBIDDEN) {
    return i18n.t('errors.forbidden403', {
      defaultValue: 'Your role does not allow this action in the active workspace.',
    })
  }
  if (status === 401) {
    return i18n.t('errors.unauthorized', {
      defaultValue: 'Your session expired. Please log in again.',
    })
  }
  return detail
}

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
    const localizedDetail = localizeError(res.status, error.detail)
    throw { status: res.status, ...error, detail: localizedDetail ?? error.detail }
  }

  if (res.status === 204) return undefined as T
  return res.json()
}
