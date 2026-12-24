import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { Toaster } from 'sonner'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { RequestEmailChangeResponse } from '@/shared/api/auth'
import type { StatusResponse } from '@/shared/api/twoFactor'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser } from '@/test/factories'
import { LocationProbe } from '@/test/router'
import { captureJson, server } from '@/test/server'
import { ChangeEmailModal } from './ChangeEmailModal'

const status = (enabled: boolean): StatusResponse => ({
  enabled, recovery_codes_remaining: enabled ? 10 : 0, tenant_required: false, staff_required: false,
})

/** Opens the modal from its URL (`?modal=change-email`) for a user with a
 *  password; `twoFactor` is what the status endpoint answers. */
function renderModal(twoFactor: () => Response = () => HttpResponse.json<StatusResponse>(status(false))) {
  useAuthStore.setState({ user: makeUser({ email: 'old@example.com', has_password: true }) })
  server.use(http.get('/api/auth/me/2fa/status/', twoFactor))
  const onChangeRequested = vi.fn()
  render(
    <MemoryRouter initialEntries={['/profile?modal=change-email']}>
      <ChangeEmailModal onChangeRequested={onChangeRequested} />
      <LocationProbe />
      <Toaster />
    </MemoryRouter>,
  )
  return { onChangeRequested }
}

const onRequest = (reply: () => Response) => captureJson('post', '/api/auth/me/email/', reply)

const accepted = () => HttpResponse.json<RequestEmailChangeResponse>(
  { detail: 'Confirmation sent.', pending_email: 'new@example.com' },
  { status: 202 },
)
const otpLabel = () => i18n.t('profile.emailChange.otpCode')

async function fill({ otp }: { otp?: string } = {}) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(i18n.t('profile.emailChange.currentPassword')), 'secret')
  if (otp) await user.type(await screen.findByLabelText(otpLabel()), otp)
  await user.type(screen.getByLabelText(i18n.t('profile.emailChange.newEmail')), 'new@example.com')
  await user.click(screen.getByRole('button', { name: i18n.t('profile.emailChange.submit') }))
}

describe('ChangeEmailModal', () => {
  it('requests the change with the password, confirms by toast and closes', async () => {
    const bodies = onRequest(accepted)
    const { onChangeRequested } = renderModal()

    await fill()

    expect(await screen.findByText(i18n.t('profile.emailChange.successToast', { email: 'new@example.com' }))).toBeInTheDocument()
    expect(bodies).toEqual([{ new_email: 'new@example.com', current_password: 'secret' }])
    expect(onChangeRequested).toHaveBeenCalledOnce()
    // Closing drops `?modal=change-email` from the URL.
    await expect.poll(() => screen.getByTestId('location').textContent).toBe('/profile')
  })

  it('also asks for a 2FA code when the account has 2FA, accepting a recovery code', async () => {
    const bodies = onRequest(accepted)
    renderModal(() => HttpResponse.json<StatusResponse>(status(true)))

    await fill({ otp: 'abcd12345x' })

    await expect.poll(() => bodies).toEqual([
      { new_email: 'new@example.com', current_password: 'secret', otp_code: 'ABCD12345X' },
    ])
  })

  it('shows the 2FA field when the backend asks for the code', async () => {
    // The status call failed, so the modal didn't know 2FA is on.
    onRequest(() => HttpResponse.json({ otp_code: 'This field is required.', code: 'required' }, { status: 400 }))
    renderModal(() => HttpResponse.json({ detail: 'Server error.' }, { status: 500 }))

    await fill()

    expect(await screen.findByLabelText(otpLabel())).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText(i18n.t('errors.required'))).toBeInTheDocument()
  })

  it('keeps the modal open with the error on the new email when it is taken', async () => {
    onRequest(() => HttpResponse.json({ new_email: 'This email is already in use.', code: 'email_in_use' }, { status: 400 }))
    const { onChangeRequested } = renderModal()

    await fill()

    expect(await screen.findByText(i18n.t('errors.emailTaken'))).toBeInTheDocument()
    expect(screen.getByLabelText(i18n.t('profile.emailChange.newEmail'))).toHaveAttribute('aria-invalid', 'true')
    expect(onChangeRequested).not.toHaveBeenCalled()
    expect(screen.getByTestId('location')).toHaveTextContent('modal=change-email')
  })
})
