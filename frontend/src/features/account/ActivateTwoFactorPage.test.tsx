import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { ActivationPreview } from '@/shared/api/twoFactor'
import { noSession, server } from '@/test/server'
import { ActivateTwoFactorPage } from './ActivateTwoFactorPage'

const preview: ActivationPreview = {
  email: 'staff@example.com',
  requested_at: 1_766_000_000,
  ip: '203.0.113.7',
  user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
}

/** Opens the emailed link: the token travels in the URL fragment. */
function renderActivate(activate: (body: { token: string; preview?: boolean }) => Response) {
  const bodies: Array<{ token: string; preview?: boolean }> = []
  server.use(
    noSession,
    http.post('/api/auth/2fa/activate/', async ({ request }) => {
      const body = (await request.json()) as { token: string; preview?: boolean }
      bodies.push(body)
      return activate(body)
    }),
  )
  window.history.replaceState(null, '', '/2fa/activate#token=act-tok')
  render(
    <MemoryRouter initialEntries={['/2fa/activate']}>
      <ActivateTwoFactorPage />
    </MemoryRouter>,
  )
  return bodies
}

const activateButton = () => screen.findByRole('button', { name: i18n.t('activate2fa.activate') })

describe('ActivateTwoFactorPage', () => {
  it('only previews on open, and activates on an explicit click', async () => {
    const bodies = renderActivate((body) => (body.preview
      ? HttpResponse.json<ActivationPreview>(preview)
      : HttpResponse.json({ recovery_codes: ['AAAA1111', 'BBBB2222'] })))

    // Mail scanners open links: loading the page must not activate anything.
    expect(await screen.findByText(i18n.t('activate2fa.confirmBody', { email: 'staff@example.com' }))).toBeInTheDocument()
    expect(bodies).toEqual([{ token: 'act-tok', preview: true }])
    expect(window.location.hash).toBe('')

    await userEvent.click(await activateButton())

    expect(await screen.findByText(i18n.t('activate2fa.successTitle'))).toBeInTheDocument()
    expect(screen.getByText('AAAA1111')).toBeInTheDocument()
    expect(bodies).toEqual([{ token: 'act-tok', preview: true }, { token: 'act-tok' }])
  })

  it('reports a spent or invalid link without offering a retry', async () => {
    renderActivate(() => HttpResponse.json({ detail: 'Invalid or expired token.', code: 'token_invalid' }, { status: 400 }))

    expect(await screen.findByText(i18n.t('errors.tokenInvalid'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: i18n.t('activate2fa.retry') })).not.toBeInTheDocument()
  })

  it('says 2FA is probably on when a retried activation finds the link already used', async () => {
    let activations = 0
    renderActivate((body) => {
      if (body.preview) return HttpResponse.json<ActivationPreview>(preview)
      activations += 1
      // First try: the server activated but the answer was lost (502 from
      // the edge); the retry then finds the token spent.
      return activations === 1
        ? HttpResponse.json({ detail: 'Bad gateway.' }, { status: 502 })
        : HttpResponse.json({ detail: 'Invalid or expired token.', code: 'token_invalid' }, { status: 400 })
    })

    await userEvent.click(await activateButton())
    await userEvent.click(await screen.findByRole('button', { name: i18n.t('activate2fa.retry') }))

    expect(await screen.findByText(i18n.t('activate2fa.maybeActive'))).toBeInTheDocument()
    expect(activations).toBe(2)
  })
})
