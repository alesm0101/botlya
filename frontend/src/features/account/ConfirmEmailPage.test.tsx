import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { AuthUser, ConfirmEmailResponse } from '@/shared/api/auth'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser } from '@/test/factories'
import { noSession, server } from '@/test/server'
import { ConfirmEmailPage } from './ConfirmEmailPage'

function renderConfirm(key = 'conf-key') {
  render(
    <MemoryRouter initialEntries={[`/confirm-email/${key}`]}>
      <Routes>
        <Route path="/confirm-email/:key" element={<ConfirmEmailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ConfirmEmailPage', () => {
  it('confirms the new email once and refreshes the session with it', async () => {
    let confirmCalls = 0
    server.use(
      http.post('/api/auth/email/confirm/conf-key/', () => {
        confirmCalls += 1
        return HttpResponse.json<ConfirmEmailResponse>({ detail: 'Email updated.', email: 'new@example.com' })
      }),
      http.get('/api/auth/me/', () => HttpResponse.json<AuthUser>(makeUser({ email: 'new@example.com' }))),
    )
    renderConfirm()

    expect(await screen.findByText(i18n.t('confirmEmail.successBody', { email: 'new@example.com' }))).toBeInTheDocument()
    expect(confirmCalls).toBe(1)
    await expect.poll(() => useAuthStore.getState().user?.email).toBe('new@example.com')
  })

  it.each([
    ['expired', { detail: 'This confirmation link has expired.', code: 'expired' }, 400, 'Expired'],
    ['taken by another account', { detail: 'This email is already in use.', code: 'email_in_use' }, 409, 'Taken'],
    ['invalid', { detail: 'Invalid confirmation link.', code: 'invalid' }, 400, 'Invalid'],
  ])('explains a link that is %s, without a retry', async (_label, body, status, suffix) => {
    server.use(http.post('/api/auth/email/confirm/conf-key/', () => HttpResponse.json(body, { status })))
    renderConfirm()

    expect(await screen.findByText(i18n.t(`confirmEmail.error${suffix}Title`))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: i18n.t('confirmEmail.retry') })).not.toBeInTheDocument()
  })

  it('retries the same link after a server error, which did not spend it', async () => {
    let confirmCalls = 0
    server.use(
      http.post('/api/auth/email/confirm/conf-key/', () => {
        confirmCalls += 1
        return confirmCalls === 1
          ? HttpResponse.json({ detail: 'Server error.' }, { status: 502 })
          : HttpResponse.json<ConfirmEmailResponse>({ detail: 'Email updated.', email: 'new@example.com' })
      }),
      noSession,
    )
    renderConfirm()

    await userEvent.click(await screen.findByRole('button', { name: i18n.t('confirmEmail.retry') }))

    expect(await screen.findByText(i18n.t('confirmEmail.successTitle'))).toBeInTheDocument()
    expect(confirmCalls).toBe(2)
  })
})
