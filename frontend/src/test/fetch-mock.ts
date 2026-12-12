import { vi } from 'vitest'

/** A request the code under test sent through `fetch`. */
export interface RecordedRequest {
  method: string
  /** Path without the `/api` prefix, e.g. `/workspaces/w1/activate/`. */
  path: string
  headers: Record<string, string>
  /** Parsed JSON body (or the raw body when it isn't a string). */
  body: unknown
}

export interface MockResponse {
  status?: number
  body?: unknown
}

type Route = MockResponse | ((request: RecordedRequest) => MockResponse)

/**
 * Fake the network boundary: stub the global `fetch` with a router keyed by
 * `"<METHOD> <path>"` (path without `/api`). Everything above it — `apiFetch`,
 * the `lib/*` clients, the stores — runs for real. A request with no route
 * fails the call loudly. `GET /auth/csrf/` answers by default (override it to
 * test CSRF handling). Returns the list of requests made, in order.
 *
 *   const { requests } = mockFetch({
 *     'POST /workspaces/w1/activate/': { body: { user } },
 *   })
 */
export function mockFetch(routes: Record<string, Route>) {
  const table: Record<string, Route> = {
    'GET /auth/csrf/': { body: { csrfToken: 'test-csrf-token' } },
    ...routes,
  }
  const requests: RecordedRequest[] = []

  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(raw, 'http://localhost')
    const method = (init.method ?? 'GET').toUpperCase()
    const path = url.pathname.replace(/^\/api(?=\/)/, '')
    const request: RecordedRequest = {
      method,
      path,
      headers: { ...(init.headers as Record<string, string> | undefined) },
      body: typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? null),
    }
    requests.push(request)

    const route = table[`${method} ${path}`]
    if (!route) throw new Error(`mockFetch: no route for ${method} ${path}`)
    const { status = 200, body } = typeof route === 'function' ? route(request) : route
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }))

  return { requests }
}
