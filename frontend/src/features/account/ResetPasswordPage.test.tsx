import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { Toaster } from 'sonner'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import { noSession, recordRequests, server } from '@/test/server'
import { ResetPasswordPage } from './ResetPasswordPage'

function renderReset(entry = '/reset-password?uid=MQ&token=tok-1') {
  server.use(noSession)
  render(
    <MemoryRouter initialEntries={[entry]}>
      <ResetPasswordPage />
      <Toaster />
    </MemoryRouter>,
  )
}

async function fillAndSubmit(password: string, confirm = password) {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText(i18n.t('auth.resetPassword.newPassword')), password)
  await user.type(screen.getByLabelText(i18n.t('auth.resetPassword.confirmPassword')), confirm)
  await user.click(screen.getByRole('button', { name: i18n.t('auth.resetPassword.submit') }))
}

describe('ResetPasswordPage', () => {
  it('sets the new password with the uid and token from the link', async () => {
    let body: unknown
    server.use(http.post('/api/auth/reset-password/', async ({ request }) => {
      body = await request.json()
      return HttpResponse.json({ detail: 'Password has been reset successfully.' })
    }))
    renderReset()

    await fillAndSubmit('a-new-passphrase')

    await screen.findAllByText(i18n.t('auth.resetPassword.success'))
    expect(body).toEqual({ uid: 'MQ', token: 'tok-1', new_password: 'a-new-passphrase' })
  })

  it('does not send passwords that do not match', async () => {
    const requests = recordRequests()
    renderReset()

    await fillAndSubmit('a-new-passphrase', 'another-passphrase')

    expect(await screen.findByText(i18n.t('auth.resetPassword.mismatch'))).toBeInTheDocument()
    expect(requests.filter((r) => r.method === 'POST')).toEqual([])
  })

  it("shows the backend's password rules when it rejects the password", async () => {
    server.use(http.post('/api/auth/reset-password/', () =>
      HttpResponse.json({ detail: ['This password is too common.'] }, { status: 400 })))
    renderReset()

    await fillAndSubmit('password123')

    await screen.findAllByText('This password is too common.')
    expect(screen.getByLabelText(i18n.t('auth.resetPassword.newPassword'))).toBeInTheDocument()
  })

  it('refuses a link without uid or token', async () => {
    renderReset('/reset-password?uid=MQ')

    expect(await screen.findByText(i18n.t('auth.resetPassword.invalidLink'))).toBeInTheDocument()
    expect(screen.queryByLabelText(i18n.t('auth.resetPassword.newPassword'))).not.toBeInTheDocument()
  })
})
