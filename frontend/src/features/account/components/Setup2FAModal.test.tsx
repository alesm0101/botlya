import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { ConfirmResponse, SetupResponse } from '@/shared/api/twoFactor'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser } from '@/test/factories'
import { captureJson, server } from '@/test/server'
import { completeTwoFactorSetup } from '@/test/twoFactor'
import { Setup2FAModal } from './Setup2FAModal'

/** Opening the modal from the profile: a logged-in user, no setup token. */
function renderFromProfile(confirm: () => Response) {
  useAuthStore.setState({ user: makeUser({ has_password: true }) })
  server.use(http.post('/api/auth/me/2fa/setup/', () =>
    HttpResponse.json<SetupResponse>({ otpauth_uri: 'otpauth://totp/Botlya:user?secret=ABC' })))
  const confirmBodies = captureJson('post', '/api/auth/me/2fa/confirm/', confirm)
  const onCompleted = vi.fn()
  const onClose = vi.fn()
  render(
    <MemoryRouter>
      <Setup2FAModal open onClose={onClose} onCompleted={onCompleted} />
    </MemoryRouter>,
  )
  return { confirmBodies, onCompleted, onClose }
}

/** The step-up dialog that asks for the password before activating. */
async function enterPassword(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole('dialog', { name: i18n.t('stepUp.title') })
  await user.type(within(dialog).getByLabelText(i18n.t('profile.currentPassword')), 'secret')
  await user.click(within(dialog).getByRole('button', { name: i18n.t('stepUp.confirm') }))
}

/** Types the code, confirms and passes the step-up. */
async function confirmWithPassword(user: ReturnType<typeof userEvent.setup>) {
  await completeTwoFactorSetup(user, { untilConfirm: true })
  await enterPassword(user)
}

describe('Setup2FAModal (from the profile)', () => {
  it('asks for the password before activating, then shows the recovery codes', async () => {
    const { confirmBodies, onCompleted, onClose } = renderFromProfile(() =>
      HttpResponse.json<ConfirmResponse>({ recovery_codes: ['AAAA1111', 'BBBB2222'] }))
    const user = userEvent.setup()

    await completeTwoFactorSetup(user, { untilConfirm: true })
    await enterPassword(user)

    expect(await screen.findByText('AAAA1111')).toBeInTheDocument()
    expect(confirmBodies).toEqual([{ code: '123456', current_password: 'secret' }])
    // The codes must be acknowledged before the modal can close.
    const done = screen.getByRole('button', { name: i18n.t('profile.twoFactor.done') })
    expect(done).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: i18n.t('profile.twoFactor.acknowledgement') }))
    await user.click(done)

    expect(onCompleted).toHaveBeenCalledWith({ recovery_codes: ['AAAA1111', 'BBBB2222'] })
    expect(onClose).toHaveBeenCalled()
  })

  it('stays on the code step when the code is wrong', async () => {
    const { onCompleted } = renderFromProfile(() =>
      HttpResponse.json({ detail: 'Invalid code.', code: 'invalid_otp' }, { status: 400 }))
    const user = userEvent.setup()

    await confirmWithPassword(user)

    // Back on the code step: the password dialog is gone, the error is on the setup dialog.
    const setup = screen.getByRole('dialog', { name: i18n.t('profile.twoFactor.setupTitle') })
    expect(await within(setup).findByText(i18n.t('errors.invalidOtp'))).toBeInTheDocument()
    expect(within(setup).getByLabelText(i18n.t('profile.twoFactor.codeLabel'))).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: i18n.t('stepUp.title') })).not.toBeInTheDocument()
    expect(onCompleted).not.toHaveBeenCalled()
  })

  it('tells platform staff to finish from the emailed link, without recovery codes', async () => {
    const { onCompleted } = renderFromProfile(() =>
      HttpResponse.json<ConfirmResponse>({ code: 'staff_2fa_email_sent' }, { status: 202 }))
    const user = userEvent.setup()

    await confirmWithPassword(user)

    expect(await screen.findByText(i18n.t('profile.twoFactor.emailSentTitle'))).toBeInTheDocument()
    expect(screen.queryByText(i18n.t('profile.twoFactor.saveCodesTitle'))).not.toBeInTheDocument()
    expect(onCompleted).not.toHaveBeenCalled()
  })
})
