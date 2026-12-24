import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser } from '@/test/factories'
import { captureJson } from '@/test/server'
import { RegenerateCodesDialog } from './RegenerateCodesDialog'

function renderDialog({ hasPassword = true } = {}) {
  useAuthStore.setState({ user: makeUser({ has_password: hasPassword }) })
  const onRegenerated = vi.fn()
  const onClose = vi.fn()
  render(
    <MemoryRouter>
      <RegenerateCodesDialog open onClose={onClose} onRegenerated={onRegenerated} />
    </MemoryRouter>,
  )
  return { onRegenerated, onClose }
}

const onRegenerate = (reply: () => Response) => captureJson('post', '/api/auth/me/2fa/regenerate-codes/', reply)

const codeField = () => screen.getByLabelText(i18n.t('profile.twoFactor.codeLabel'))
const submit = () => userEvent.click(screen.getByRole('button', { name: i18n.t('profile.twoFactor.regenerateConfirm') }))

describe('RegenerateCodesDialog', () => {
  it('hands the new codes to the caller after the password and an authenticator code', async () => {
    const bodies = onRegenerate(() => HttpResponse.json({ recovery_codes: ['NEW0000001', 'NEW0000002'] }))
    const { onRegenerated, onClose } = renderDialog()

    await userEvent.type(screen.getByLabelText(i18n.t('profile.currentPassword')), 'secret')
    await userEvent.type(codeField(), '123456')
    await submit()

    await expect.poll(() => onRegenerated.mock.calls).toEqual([[['NEW0000001', 'NEW0000002']]])
    expect(bodies).toEqual([{ code: '123456', current_password: 'secret' }])
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('sends no password for an account without one', async () => {
    const bodies = onRegenerate(() => HttpResponse.json({ recovery_codes: ['NEW0000001'] }))
    const { onRegenerated } = renderDialog({ hasPassword: false })

    await userEvent.type(codeField(), '123456')
    await submit()

    await expect.poll(() => onRegenerated.mock.calls.length).toBe(1)
    expect(bodies).toEqual([{ code: '123456' }])
  })

  it('accepts only a 6-digit authenticator code, not a recovery code', async () => {
    const bodies = onRegenerate(() => HttpResponse.json({ recovery_codes: [] }))
    renderDialog({ hasPassword: false })

    // The field drops letters: a recovery code can't mint new codes.
    await userEvent.type(codeField(), 'ABCD1234')
    expect(codeField()).toHaveValue('1234')
    await submit()

    expect(await screen.findByText(i18n.t('profile.twoFactor.codeInvalid'))).toBeInTheDocument()
    expect(bodies).toEqual([])
  })

  it('keeps the old codes and marks the code field when the code is wrong', async () => {
    onRegenerate(() => HttpResponse.json({ otp_code: 'Invalid code.', code: 'invalid_otp' }, { status: 400 }))
    const { onRegenerated } = renderDialog({ hasPassword: false })

    await userEvent.type(codeField(), '000000')
    await submit()

    expect(await screen.findByText(i18n.t('errors.invalidOtp'))).toBeInTheDocument()
    expect(codeField()).toHaveAttribute('aria-invalid', 'true')
    expect(onRegenerated).not.toHaveBeenCalled()
  })
})
