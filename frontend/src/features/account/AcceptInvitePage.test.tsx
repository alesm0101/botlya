import { describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { Toaster } from 'sonner'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { AcceptInviteResult } from '@/shared/api/team'
import type { Workspace } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser, makeWorkspace } from '@/test/factories'
import { LocationProbe } from '@/test/router'
import { recordRequests, server } from '@/test/server'
import { completeTwoFactorSetup } from '@/test/twoFactor'
import { AcceptInvitePage } from './AcceptInvitePage'

const acme = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme' })
const invitee = makeUser(
  { email: 'new@example.com', ui_locale: 'en', theme: 'light', role: 'editor' },
  { activeWorkspace: acme },
)

/** The invite page, plus its own location probe (the URL it is showing). */
function InviteRoute() {
  return (
    <>
      <AcceptInvitePage />
      <LocationProbe testId="invite-location" />
    </>
  )
}

function renderInvite(entry: string) {
  server.use(http.get('/api/workspaces/', () => HttpResponse.json<Workspace[]>([acme])))
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/accept-invite" element={<InviteRoute />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
      <Toaster />
    </MemoryRouter>,
  )
}

const acceptButton = () => screen.getByRole('button', { name: i18n.t('auth.acceptInvite.submit') })

/** Captures the JSON bodies POSTed to the accept endpoint, answering with `reply`. */
function onAccept(reply: () => Response) {
  const bodies: unknown[] = []
  server.use(http.post('/api/team/accept-invite/', async ({ request }) => {
    bodies.push(await request.json())
    return reply()
  }))
  return bodies
}

/** The tenant requires 2FA: accepting returns a pending setup token and the
 *  pending-invite setup endpoint hands out a secret. Returns the setup bodies. */
function pendingSetup() {
  const setupBodies: unknown[] = []
  onAccept(() => HttpResponse.json<AcceptInviteResult>(
    { requires_2fa_setup: true, pending_invite: true, setup_token: 'pending-tok' },
    { status: 202 },
  ))
  server.use(http.post('/api/team/pending-invite/2fa-setup/', async ({ request }) => {
    setupBodies.push(await request.json())
    return HttpResponse.json({ otpauth_uri: 'otpauth://totp/Botlya:new?secret=ABC' })
  }))
  return setupBodies
}

describe('AcceptInvitePage', () => {
  it('shows the invalid-invitation card when the link has no token', () => {
    renderInvite('/accept-invite')

    expect(screen.getByText(i18n.t('auth.acceptInvite.invalidTitle'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: i18n.t('auth.acceptInvite.submit') })).not.toBeInTheDocument()
  })

  it('creates the account, logs the new member in and goes home', async () => {
    const bodies = onAccept(() => HttpResponse.json<AcceptInviteResult>({ user: invitee }))
    renderInvite('/accept-invite?token=raw-token')

    // The secret leaves the address bar as soon as the page has read it.
    expect(await screen.findByTestId('invite-location')).toHaveTextContent(/^\/accept-invite$/)

    const user = userEvent.setup()
    await user.type(screen.getByLabelText(i18n.t('auth.acceptInvite.firstName')), 'Ana')
    await user.type(screen.getByLabelText(i18n.t('auth.acceptInvite.passwordLabel')), 'long-enough-pass')
    await user.click(acceptButton())

    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/$/)
    expect(bodies).toEqual([{ token: 'raw-token', first_name: 'Ana', password: 'long-enough-pass' }])
    expect(useAuthStore.getState().user?.email).toBe('new@example.com')
  })

  it('does not send a password shorter than 8 characters', async () => {
    const requests = recordRequests()
    renderInvite('/accept-invite?token=raw-token')

    const user = userEvent.setup()
    await user.type(screen.getByLabelText(i18n.t('auth.acceptInvite.passwordLabel')), 'short')
    await user.click(acceptButton())

    expect(await screen.findByText(i18n.t('profile.passwordTooShort'))).toBeInTheDocument()
    expect(requests.filter((r) => r.method === 'POST')).toEqual([])
  })

  it('shows the password the backend rejected on the field', async () => {
    onAccept(() => HttpResponse.json({ password: ['This password is too common.'] }, { status: 400 }))
    renderInvite('/accept-invite?token=raw-token')

    const user = userEvent.setup()
    await user.type(screen.getByLabelText(i18n.t('auth.acceptInvite.passwordLabel')), 'password1')
    await user.click(acceptButton())

    await screen.findAllByText('This password is too common.')
    expect(screen.getByLabelText(i18n.t('auth.acceptInvite.passwordLabel'))).toHaveAttribute('aria-invalid', 'true')
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('sends an existing account through /login with a continuation id, never the raw token', async () => {
    let continuationBody: unknown
    onAccept(() => HttpResponse.json(
      { detail: 'Sign in to accept this invitation.', requires_login: true, email: 'old@example.com' },
      { status: 401 },
    ))
    server.use(http.post('/api/team/invite-continuation/', async ({ request }) => {
      continuationBody = await request.json()
      return HttpResponse.json({ continuation_id: 'cont-1' })
    }))
    renderInvite('/accept-invite?token=raw-token')

    await userEvent.click(acceptButton())

    // Exactly this URL: the raw token is nowhere in it.
    expect((await screen.findByTestId('location')).textContent).toBe(
      `/login?next=${encodeURIComponent('/accept-invite?continuation=cont-1')}`,
    )
    expect(continuationBody).toEqual({ token: 'raw-token' })
  })

  it('accepts with the continuation id after the user signed in', async () => {
    const bodies = onAccept(() => HttpResponse.json<AcceptInviteResult>({ user: invitee }))
    renderInvite('/accept-invite?continuation=cont-1')

    await userEvent.click(acceptButton())

    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/$/)
    expect(bodies).toEqual([{ continuation: 'cont-1' }])
  })

  it('offers to switch account when signed in as someone else, keeping the invite', async () => {
    useAuthStore.setState({ user: makeUser({ email: 'other@example.com' }) })
    const requests = recordRequests()
    onAccept(() => HttpResponse.json(
      { detail: 'This invitation is for a different account.', wrong_user: true, email: 'new@example.com' },
      { status: 403 },
    ))
    server.use(
      http.post('/api/auth/logout/', () => HttpResponse.json({ detail: 'Logged out.' })),
      http.post('/api/team/invite-continuation/', () => HttpResponse.json({ continuation_id: 'cont-2' })),
    )
    renderInvite('/accept-invite?token=raw-token')

    await userEvent.click(acceptButton())
    expect(await screen.findByText(i18n.t('auth.acceptInvite.wrongUserTitle'))).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: i18n.t('auth.acceptInvite.switchAccount') }))

    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/login?next=${encodeURIComponent('/accept-invite?continuation=cont-2')}`,
    )
    expect(useAuthStore.getState().user).toBeNull()
    expect(requests.filter((r) => r.method === 'POST').map((r) => r.path)).toEqual([
      '/team/accept-invite/', '/auth/logout/', '/team/invite-continuation/',
    ])
  })

  it.each([
    ['an expired invitation', { detail: 'This invitation has expired.' }, 410, 'auth.acceptInvite.expiredTitle'],
    [
      'a suspended tenant',
      { detail: 'This tenant is no longer active. Contact support.', code: 'tenant_inactive' },
      410,
      'auth.acceptInvite.tenantInactiveTitle',
    ],
    [
      'an email registered meanwhile',
      { detail: 'An account with this email was just created.', code: 'email_in_use' },
      409,
      'auth.acceptInvite.conflictTitle',
    ],
  ])('explains %s', async (_label, body, status, titleKey) => {
    onAccept(() => HttpResponse.json(body, { status }))
    renderInvite('/accept-invite?token=raw-token')

    await userEvent.click(acceptButton())

    expect(await screen.findByText(i18n.t(titleKey))).toBeInTheDocument()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('creates the account only after 2FA is set up when the tenant requires it', async () => {
    const setupBodies = pendingSetup()
    const confirmBodies: unknown[] = []
    server.use(http.post('/api/team/pending-invite/2fa-confirm/', async ({ request }) => {
      confirmBodies.push(await request.json())
      return HttpResponse.json({ recovery_codes: ['AAAA1111'], user: invitee })
    }))
    renderInvite('/accept-invite?token=raw-token')

    const user = userEvent.setup()
    await user.type(screen.getByLabelText(i18n.t('auth.acceptInvite.passwordLabel')), 'long-enough-pass')
    await user.click(acceptButton())
    await completeTwoFactorSetup(user)

    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/$/)
    expect(setupBodies).toEqual([{ setup_token: 'pending-tok' }])
    expect(confirmBodies).toEqual([{ setup_token: 'pending-tok', code: '123456' }])
    expect(useAuthStore.getState().user?.email).toBe('new@example.com')
  })

  it('keeps the same 2FA secret when the language changes during setup', async () => {
    const setupBodies = pendingSetup()
    renderInvite('/accept-invite?token=raw-token')

    await userEvent.click(acceptButton())
    await screen.findByLabelText(i18n.t('profile.twoFactor.codeLabel'))
    // Each setup call rotates the secret: a second one would invalidate
    // the QR the user has just scanned.
    await act(() => i18n.changeLanguage('es'))

    expect(await screen.findByLabelText(i18n.t('profile.twoFactor.codeLabel'))).toBeInTheDocument()
    expect(setupBodies).toHaveLength(1)
  })

  it('shows the suspended-tenant card when the tenant is suspended during 2FA setup', async () => {
    pendingSetup()
    server.use(http.post('/api/team/pending-invite/2fa-confirm/', () => HttpResponse.json(
      { detail: 'This tenant is no longer active. Contact support.', code: 'tenant_inactive' },
      { status: 410 },
    )))
    renderInvite('/accept-invite?token=raw-token')

    const user = userEvent.setup()
    await user.click(acceptButton())
    await completeTwoFactorSetup(user, { untilConfirm: true })

    expect(await screen.findByText(i18n.t('auth.acceptInvite.tenantInactiveTitle'))).toBeInTheDocument()
    expect(useAuthStore.getState().user).toBeNull()
  })
})
