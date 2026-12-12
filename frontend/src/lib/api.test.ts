import { describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { mockFetch } from '@/test/fetch-mock'
import { apiFetch } from './api'

describe('apiFetch', () => {
  it('sends the CSRF token and the JSON body on writes', async () => {
    const { requests } = mockFetch({
      'GET /auth/csrf/': { body: { csrfToken: 'tok-1' } },
      'POST /pages/': { status: 201, body: { id: 'p1' } },
    })

    await expect(
      apiFetch('/pages/', { method: 'POST', body: JSON.stringify({ title: 'Home' }) }),
    ).resolves.toEqual({ id: 'p1' })

    const post = requests.find((r) => r.method === 'POST')
    expect(post?.headers['X-CSRFToken']).toBe('tok-1')
    expect(post?.body).toEqual({ title: 'Home' })
  })

  it('does not ask for a CSRF token on reads', async () => {
    const { requests } = mockFetch({ 'GET /pages/': { body: [] } })

    await apiFetch('/pages/')

    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /pages/'])
  })

  it('replaces a coded backend error with the translated message, on detail and on its field', async () => {
    mockFetch({
      'POST /auth/email/change/': {
        status: 400,
        body: { code: 'email_in_use', new_email: ['A user with that email already exists.'] },
      },
    })

    await expect(
      apiFetch('/auth/email/change/', { method: 'POST', body: '{}' }),
    ).rejects.toMatchObject({
      status: 400,
      detail: i18n.t('errors.emailTaken'),
      new_email: i18n.t('errors.emailTaken'),
    })
  })

  it("translates DRF's generic permission-denied message", async () => {
    mockFetch({
      'GET /billing/': {
        status: 403,
        body: { detail: 'You do not have permission to perform this action.' },
      },
    })

    await expect(apiFetch('/billing/')).rejects.toMatchObject({
      status: 403,
      detail: i18n.t('errors.forbidden403'),
    })
  })

  it('resolves to undefined on 204 No Content', async () => {
    mockFetch({ 'DELETE /pages/p1/': { status: 204 } })

    await expect(apiFetch('/pages/p1/', { method: 'DELETE' })).resolves.toBeUndefined()
  })
})
