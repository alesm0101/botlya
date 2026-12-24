import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import { updateTenantRequire2fa } from '@/shared/api/twoFactor'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser } from '@/test/factories'
import { recordRequests, server } from '@/test/server'
import { isStepUpCancelled, useStepUp } from './useStepUp'

/** A sensitive action behind the step-up (turning off the tenant's 2FA
 *  requirement, as SettingsPage does), with its outcome on screen. */
function SensitiveAction() {
  const { requestStepUp, stepUpDialog } = useStepUp()
  const [outcome, setOutcome] = useState('')
  const run = () => {
    requestStepUp((password) => updateTenantRequire2fa(false, password ?? '')).then(
      () => setOutcome('done'),
      (err: unknown) => setOutcome(isStepUpCancelled(err) ? 'cancelled' : 'failed'),
    )
  }
  return (
    <>
      <button type="button" onClick={run}>Turn off</button>
      <p data-testid="outcome">{outcome}</p>
      {stepUpDialog}
    </>
  )
}

/** Answers the endpoint; returns the bodies it received. */
function onRequire2fa(reply: (body: { current_password?: string }) => Response) {
  const bodies: Array<{ require_2fa: boolean; current_password?: string }> = []
  server.use(http.patch('/api/auth/me/tenant/require-2fa/', async ({ request }) => {
    const body = (await request.json()) as { require_2fa: boolean; current_password?: string }
    bodies.push(body)
    return reply(body)
  }))
  return bodies
}

const passwordField = () => screen.findByLabelText(i18n.t('profile.currentPassword'))

describe('useStepUp', () => {
  it('asks for the password and runs the action with it; a wrong one stays in the dialog', async () => {
    useAuthStore.setState({ user: makeUser({ has_password: true }) })
    const bodies = onRequire2fa((body) => (body.current_password === 'right'
      ? HttpResponse.json({ require_2fa: false })
      : HttpResponse.json({ detail: 'Wrong password.', code: 'current_password_invalid' }, { status: 400 })))
    const user = userEvent.setup()
    render(<MemoryRouter><SensitiveAction /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: 'Turn off' }))
    await user.type(await passwordField(), 'wrong')
    await user.click(screen.getByRole('button', { name: i18n.t('stepUp.confirm') }))
    expect(await screen.findByText(i18n.t('errors.currentPasswordInvalid'))).toBeInTheDocument()
    expect(screen.getByTestId('outcome')).toBeEmptyDOMElement()

    const field = await passwordField()
    await user.clear(field)
    await user.type(field, 'right')
    await user.click(screen.getByRole('button', { name: i18n.t('stepUp.confirm') }))

    await expect.poll(() => screen.getByTestId('outcome').textContent).toBe('done')
    expect(bodies.map((b) => b.current_password)).toEqual(['wrong', 'right'])
  })

  it('cancels without calling the backend when the dialog is closed', async () => {
    useAuthStore.setState({ user: makeUser({ has_password: true }) })
    const requests = recordRequests()
    const user = userEvent.setup()
    render(<MemoryRouter><SensitiveAction /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: 'Turn off' }))
    await passwordField()
    await user.click(screen.getByRole('button', { name: i18n.t('common.cancel') }))

    await expect.poll(() => screen.getByTestId('outcome').textContent).toBe('cancelled')
    expect(requests).toEqual([])
  })

  it('runs the action directly for an account without a password, and asks to log in again when the session is too old', async () => {
    useAuthStore.setState({ user: makeUser({ has_password: false }) })
    const bodies = onRequire2fa(() =>
      HttpResponse.json({ detail: 'Log in again to continue.', code: 'reauth_required' }, { status: 403 }))
    const user = userEvent.setup()
    render(<MemoryRouter><SensitiveAction /></MemoryRouter>)

    await user.click(screen.getByRole('button', { name: 'Turn off' }))

    expect(await screen.findByText(i18n.t('errors.reauthRequired'))).toBeInTheDocument()
    expect(screen.queryByLabelText(i18n.t('profile.currentPassword'))).not.toBeInTheDocument()
    expect(bodies).toEqual([{ require_2fa: false, current_password: '' }])
  })
})
