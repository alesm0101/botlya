import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { Toaster } from 'sonner'
import { HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser } from '@/test/factories'
import { captureJson } from '@/test/server'
import { Disable2FAModal } from './Disable2FAModal'

function renderModal(open: boolean) {
  return <Disable2FAModal open={open} onClose={() => {}} onDisabled={() => {}} />
}

const codeLabel = () => i18n.t('profile.twoFactor.codeLabel')
const passwordLabel = () => i18n.t('profile.currentPassword')

/** Opens the modal for a user with (or without) a password; returns the callbacks. */
function renderOpen({ hasPassword = true } = {}) {
  useAuthStore.setState({ user: makeUser({ has_password: hasPassword }) })
  const onClose = vi.fn()
  const onDisabled = vi.fn()
  render(
    <MemoryRouter>
      <Disable2FAModal open onClose={onClose} onDisabled={onDisabled} />
      <Toaster />
    </MemoryRouter>,
  )
  return { onClose, onDisabled }
}

const onDisable = (reply: () => Response) => captureJson('post', '/api/auth/me/2fa/disable/', reply)

async function fillAndSubmit({ withPassword = true } = {}) {
  const user = userEvent.setup()
  if (withPassword) await user.type(screen.getByLabelText(passwordLabel()), 'secret')
  await user.type(screen.getByLabelText(codeLabel()), '123456')
  await user.click(screen.getByRole('button', { name: i18n.t('profile.twoFactor.disableConfirm') }))
}

describe('Disable2FAModal', () => {
  it('starts with an empty form every time it opens', async () => {
    useAuthStore.setState({ user: makeUser({ has_password: true }) })
    const { rerender } = render(renderModal(true))

    await userEvent.type(screen.getByLabelText(passwordLabel()), 'secret')
    await userEvent.type(screen.getByLabelText(codeLabel()), '123456')
    expect(screen.getByLabelText(codeLabel())).toHaveValue('123456')

    rerender(renderModal(false))
    rerender(renderModal(true))

    expect(await screen.findByLabelText(codeLabel())).toHaveValue('')
    expect(screen.getByLabelText(passwordLabel())).toHaveValue('')
  })

  it('turns 2FA off with the password and a code', async () => {
    const bodies = onDisable(() => new HttpResponse(null, { status: 204 }))
    const { onClose, onDisabled } = renderOpen()

    await fillAndSubmit()

    expect(await screen.findByText(i18n.t('profile.twoFactor.disabledToast'))).toBeInTheDocument()
    expect(bodies).toEqual([{ current_password: 'secret', code: '123456' }])
    expect(onDisabled).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it.each([
    ['a wrong password', { current_password: 'Current password is incorrect.', code: 'current_password_invalid' }, passwordLabel, 'errors.currentPasswordInvalid'],
    ['a wrong code', { otp_code: 'Invalid code.', code: 'invalid_otp' }, codeLabel, 'errors.invalidOtp'],
  ])('keeps 2FA on and marks the field after %s', async (_label, body, fieldLabel, messageKey) => {
    onDisable(() => HttpResponse.json(body, { status: 400 }))
    const { onDisabled } = renderOpen()

    await fillAndSubmit()

    expect(await screen.findByText(i18n.t(messageKey))).toBeInTheDocument()
    expect(screen.getByLabelText(fieldLabel())).toHaveAttribute('aria-invalid', 'true')
    expect(onDisabled).not.toHaveBeenCalled()
  })

  it("explains that the tenant's requirement blocks it", async () => {
    onDisable(() => HttpResponse.json(
      { detail: 'Your tenant requires 2FA.', code: 'tenant_2fa_required' },
      { status: 400 },
    ))
    const { onDisabled } = renderOpen()

    await fillAndSubmit()

    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('errors.tenant2faRequired'))
    expect(onDisabled).not.toHaveBeenCalled()
  })

  it('asks a passwordless account only for the code, and to log in again when the session is old', async () => {
    const bodies = onDisable(() => HttpResponse.json(
      { detail: 'For your security, log in again to continue.', code: 'reauth_required' },
      { status: 403 },
    ))
    renderOpen({ hasPassword: false })

    expect(screen.queryByLabelText(passwordLabel())).not.toBeInTheDocument()
    await fillAndSubmit({ withPassword: false })

    expect(await screen.findByText(i18n.t('errors.reauthRequired'))).toBeInTheDocument()
    expect(bodies).toEqual([{ current_password: '', code: '123456' }])
  })
})
