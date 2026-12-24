import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import { recordRequests, server } from '@/test/server'
import { apiFetch } from './client'

describe('apiFetch', () => {
  it('sends the CSRF token and the JSON body on writes', async () => {
    let sent: { token: string | null; body: unknown } | undefined
    server.use(
      http.get('/api/auth/csrf/', () => HttpResponse.json({ csrfToken: 'tok-1' })),
      http.post('/api/pages/', async ({ request }) => {
        sent = { token: request.headers.get('X-CSRFToken'), body: await request.json() }
        return HttpResponse.json({ id: 'p1' }, { status: 201 })
      }),
    )

    await expect(
      apiFetch('/pages/', { method: 'POST', body: JSON.stringify({ title: 'Home' }) }),
    ).resolves.toEqual({ id: 'p1' })

    expect(sent).toEqual({ token: 'tok-1', body: { title: 'Home' } })
  })

  it('does not ask for a CSRF token on reads', async () => {
    server.use(http.get('/api/pages/', () => HttpResponse.json({ count: 0, next: null, previous: null, results: [] })))
    const requests = recordRequests()

    await apiFetch('/pages/')

    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /pages/'])
  })

  it('replaces a coded backend error with the translated message, on detail and on its field', async () => {
    // Real shape of POST /auth/me/email/ (request_email_change_view): the
    // field message is a plain string, not a DRF list.
    server.use(
      http.post('/api/auth/me/email/', () => HttpResponse.json(
        { new_email: 'This email is already in use.', code: 'email_in_use' },
        { status: 400 },
      )),
    )

    await expect(
      apiFetch('/auth/me/email/', { method: 'POST', body: JSON.stringify({ new_email: 'taken@example.com' }) }),
    ).rejects.toMatchObject({
      status: 400,
      detail: i18n.t('errors.emailTaken'),
      new_email: i18n.t('errors.emailTaken'),
    })
  })

  it("translates DRF's generic permission-denied message", async () => {
    // AuditLogViewSet (IsTenantAdmin) answers a non-admin with DRF's generic 403.
    server.use(
      http.get('/api/audit-log/', () => HttpResponse.json(
        { detail: 'You do not have permission to perform this action.' },
        { status: 403 },
      )),
    )

    await expect(apiFetch('/audit-log/')).rejects.toMatchObject({
      status: 403,
      detail: i18n.t('errors.forbidden403'),
    })
  })

  it("translates the edge's 413 for an oversized upload", async () => {
    // Caddy's JSON 413 (deploy/caddy/Caddyfile, handle_errors 413).
    server.use(
      http.get('/api/auth/csrf/', () => HttpResponse.json({ csrfToken: 'tok-1' })),
      http.post('/api/gallery/', () => HttpResponse.json(
        { detail: 'Request body too large.', code: 'request_too_large' },
        { status: 413 },
      )),
    )

    await expect(apiFetch('/gallery/', { method: 'POST', body: new FormData() })).rejects.toMatchObject({
      status: 413,
      detail: i18n.t('errors.requestTooLarge'),
    })
  })

  it('translates a 413 without a JSON body', async () => {
    server.use(
      http.get('/api/auth/csrf/', () => HttpResponse.json({ csrfToken: 'tok-1' })),
      http.post('/api/gallery/', () => new HttpResponse('Request Entity Too Large', { status: 413 })),
    )

    await expect(apiFetch('/gallery/', { method: 'POST', body: new FormData() })).rejects.toMatchObject({
      status: 413,
      detail: i18n.t('errors.requestTooLarge'),
    })
  })

  it('resolves to undefined on 204 No Content', async () => {
    server.use(http.delete('/api/pages/p1/', () => new HttpResponse(null, { status: 204 })))

    await expect(apiFetch('/pages/p1/', { method: 'DELETE' })).resolves.toBeUndefined()
  })
})
