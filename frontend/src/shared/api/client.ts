import i18n from '@/shared/i18n'

const API_BASE = '/api'

/** Shape thrown by `apiFetch` for any non-2xx response. The actual
 *  thrown value is `{ status, ...flattenedDrfErrors, detail }`, so
 *  every DRF field error lands as a top-level string. Catch sites
 *  that need extra field-level keys cast to a wider local type via
 *  `as ApiError & { email?: string }` — the index signature was
 *  removed because `[field: string]: unknown` silently swallowed
 *  typos (`apiError.codez` returned `unknown` with zero error). */
export interface ApiError {
  /** HTTP status; missing when the network call failed before a
   *  response landed. */
  status?: number
  /** Stable machine-readable error code emitted by the backend
   *  (e.g. `no_active_tenant`, `owner_invite_admin_forbidden`,
   *  `tenant_inactive`). Prefer this over parsing `detail`. */
  code?: string
  /** Human-readable error string (may be in the backend's locale,
   *  not the SPA's — branch on `code` for localized copy). */
  detail?: string
  /** UNFLATTENED response JSON. `flattenDrfErrors` joins arrays of
   *  objects into display strings (right for DRF validation messages,
   *  destructive for structured payloads like the 409 restore-conflict
   *  `conflicts: [{locale, slug, held_by}]`) — read those from here. */
  body?: unknown
}

// DRF returns this exact English string for any unhelpful PermissionDenied()
// without an explicit message. It tells the user *nothing* about what they
// tried to do, and ignores the active locale. We catch it here and swap in
// a translated, slightly more useful message before the error reaches the
// component-level toast/alert handlers.
const DRF_GENERIC_FORBIDDEN = 'You do not have permission to perform this action.'

/** Field names whose value is an error message when sent as a plain string
 *  (our function views; DRF serializers always send lists). */
const FIELD_ERROR_KEYS = new Set(['current_password', 'new_password', 'confirm_password', 'new_email', 'otp_code', 'email'])

/** Backend error codes with a dedicated translated message (keys in
 *  `errors.*`). A coded error replaces `detail` and the field message it
 *  is about (e.g. `new_email`), so callers never show untranslated text. */
const CODE_MESSAGES: Record<string, string> = {
  invalid_otp: 'errors.invalidOtp',
  locked: 'errors.locked',
  invalid_credentials: 'errors.invalidCredentials',
  current_password_invalid: 'errors.currentPasswordInvalid',
  required: 'errors.required',
  token_invalid: 'errors.tokenInvalid',
  setup_not_started: 'errors.setupNotStarted',
  setup_burned: 'errors.setupBurned',
  activation_limit: 'errors.activationLimit',
  two_factor_already_enabled: 'errors.twoFactorAlreadyEnabled',
  two_factor_not_enabled: 'errors.twoFactorNotEnabled',
  tenant_2fa_required: 'errors.tenant2faRequired',
  member_exists: 'errors.memberExists',
  workspace_inactive: 'errors.workspaceInactive',
  workspace_limit: 'workspace.limitReached',
  tenant_inactive: 'errors.tenantInactive',
  reauth_required: 'errors.reauthRequired',
  csrf_failed: 'errors.csrfFailed',
  hijacked_session: 'errors.hijackedSession',
  owner_remove_forbidden: 'errors.ownerRemoveForbidden',
  protected_account: 'errors.protectedAccount',
  owner_promote_forbidden: 'errors.ownerPromoteForbidden',
  invite_pending_exists: 'errors.invitePendingExists',
  email_in_use: 'errors.emailTaken',
  email_non_ascii: 'errors.emailNonAscii',
  email_invalid: 'errors.emailInvalid',
  email_unchanged: 'errors.emailUnchanged',
  staff_2fa_required: 'errors.staff2faRequired',
  // Sent by Caddy (deploy/caddy/Caddyfile) when a body exceeds its limit.
  request_too_large: 'errors.requestTooLarge',
}

function codeMessage(code: unknown): string | undefined {
  if (typeof code !== 'string' || !Object.hasOwn(CODE_MESSAGES, code)) return undefined
  return i18n.t(CODE_MESSAGES[code])
}

function localizeError(status: number, detail: string | undefined, code?: unknown): string | undefined {
  const coded = codeMessage(code)
  if (coded) return coded
  if (status === 403 && detail === DRF_GENERIC_FORBIDDEN) {
    return i18n.t('errors.forbidden403', {
      defaultValue: "Your role doesn't grant access to this resource in the active workspace. Switch to a workspace where you belong, or ask an admin for the right role.",
    })
  }
  // Any other (uncoded) 401 means the session/credentials are no longer
  // valid. Login's wrong-password 401 carries `invalid_credentials` and was
  // handled above.
  if (status === 401) {
    return i18n.t('errors.unauthorized', {
      defaultValue: 'Your session expired. Please log in again.',
    })
  }
  // A 413 from any proxy without our JSON body (e.g. a dev server).
  if (status === 413) return i18n.t('errors.requestTooLarge')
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
    const error = (await res.json().catch(() => ({ detail: i18n.t('errors.generic') }))) as Record<string, unknown>
    const detail = typeof error.detail === 'string' ? error.detail : undefined
    const localizedDetail = localizeError(res.status, detail, error.code)
    const flattened = flattenDrfErrors(error)
    const coded = codeMessage(error.code)
    // The code describes the field error when there is exactly one (or
    // every field shares it: `required`). Otherwise leave the server's
    // per-field messages alone instead of stamping one text on all.
    // Only real field errors: DRF lists or plain field messages — never
    // `detail`, `code` or other payload values (e.g. `pending_email`).
    const fieldNames = Object.keys(flattened).filter(
      (field) => !['code', 'detail', 'status', 'body'].includes(field)
        && typeof flattened[field] === 'string'
        && (Array.isArray(error[field]) || FIELD_ERROR_KEYS.has(field)),
    )
    if (coded && (fieldNames.length === 1 || error.code === 'required')) {
      for (const field of fieldNames) flattened[field] = coded
    }
    throw {
      status: res.status,
      ...flattened,
      detail: localizedDetail ?? error.detail,
      // Preserve the structured payload — flattening is lossy for arrays
      // of objects (e.g. 409 restore conflicts). Spread order keeps `body`
      // authoritative even if the backend ever emits a field named "body".
      body: error,
    }
  }

  if (res.status === 204) return undefined as T
  return res.json()
}

/** Surface the first DRF validation message from a thrown apiFetch error.
 *  DRF wraps every field-level error in a list (`{"field": ["msg"]}`) and
 *  emits bare-string only for the `detail` key (NotFound, PermissionDenied,
 *  Throttled). Callers in the gallery / blocks flow need a single string
 *  for `toast.error(...)`, so look in a small allow-list of common keys.
 *  `apiFetch` has already flattened field errors to strings; `string[]` is
 *  still accepted for errors built by hand.
 *
 *  Returns undefined when no useful message is found — caller falls back
 *  to a translated generic toast.
 */
export function readApiError(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined
  const e = err as Record<string, unknown>
  const keys = [
    'slug', 'non_field_errors', 'detail',
    'image', 'external_url', 'link_url', 'link_label',
    'alt', 'caption',
    'block', 'block_type', 'items', 'order', 'is_cover',
    'locale', 'content',
  ]
  for (const k of keys) {
    const v = e[k]
    if (typeof v === 'string' && v) return v
    if (Array.isArray(v) && typeof v[0] === 'string' && v[0]) return v[0]
  }
  return undefined
}

/** DRF returns serializer errors as `{ field: [msg, ...] }` and nested
 *  ones as `{ field: [{ subfield: [msg] }] }`. The form-level toasts in
 *  the SPA expect a flat string per field. Recursively flatten anything
 *  array/object-shaped down to "msg1 msg2" strings so callers can do
 *  `apiError.password ?? apiError.detail` and not render `[object Object]`. */
function flattenDrfErrors(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') {
      out[key] = value
    } else if (Array.isArray(value)) {
      // Most common DRF shape: array of strings, or array of nested objects.
      const parts: string[] = []
      for (const item of value) {
        if (typeof item === 'string') parts.push(item)
        else if (item && typeof item === 'object') {
          const nested = flattenDrfErrors(item)
          parts.push(...Object.values(nested).map((v) => String(v)))
        } else if (item != null) {
          parts.push(String(item))
        }
      }
      out[key] = parts.join(' ')
    } else if (value && typeof value === 'object') {
      // Pass-through nested object — preserve as a flattened sibling map
      // for callers that look up `error.someField.subField`.
      out[key] = flattenDrfErrors(value)
    } else {
      out[key] = value
    }
  }
  return out
}

/** True when an `apiFetch` error is the backend's `reauth_required`. */
export function isReauthRequired(err: unknown): boolean {
  return (err as { body?: { code?: unknown } } | null)?.body?.code === 'reauth_required'
}

/** i18n key of a coded API error (for messages translated at render time,
 *  so they follow a language switch), or null. */
export function errorMessageKey(err: unknown): string | null {
  const code = (err as { body?: { code?: unknown } } | null)?.body?.code
  return typeof code === 'string' && Object.hasOwn(CODE_MESSAGES, code) ? CODE_MESSAGES[code] : null
}

/** The error's `detail` when the backend sent a known `code` (apiFetch has
 *  already translated it), else the caller's translated fallback — never
 *  raw, untranslated backend text. */
export function localizedErrorOr(err: unknown, fallback: string): string {
  const e = err as { detail?: unknown; body?: { code?: unknown } } | null
  if (e && typeof e.detail === 'string' && codeMessage(e.body?.code)) return e.detail
  return fallback
}
