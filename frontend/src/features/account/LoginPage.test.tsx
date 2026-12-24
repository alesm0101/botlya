import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { Toaster } from 'sonner'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { AuthUser, LoginResult } from '@/shared/api/auth'
import type { ConfirmResponse, SetupResponse } from '@/shared/api/twoFactor'
import type { Workspace } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { makeUser, makeWorkspace } from '@/test/factories'
import { LocationProbe } from '@/test/router'
import { noSession, recordRequests, server } from '@/test/server'
import { completeTwoFactorSetup } from '@/test/twoFactor'
import { LoginPage } from './LoginPage'

const acme = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme' })
const loggedIn = makeUser({ ui_locale: 'en', theme: 'light', role: 'admin' }, { activeWorkspace: acme })

/** Renders /login. By default there is no session on the server (the
 *  mount-time /auth/me/ answers 401); `me` replaces that answer. Workspaces
 *  are served for the bootstrap after a login. */
function renderLogin(entry = '/login', me = noSession) {
  server.use(me, http.get('/api/workspaces/', () => HttpResponse.json<Workspace[]>([acme])))
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
      <Toaster />
    </MemoryRouter>,
  )
}

/** Text of the "set your password" link inside the invalid-credentials hint. */
const hintLinkName = () => /<resetLink>(.*)<\/resetLink>/.exec(i18n.t('auth.login.firstTimeHint'))![1]

async function submitPassword({ remember = false } = {}) {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText(i18n.t('auth.login.email')), 'ana@example.com')
  await user.type(screen.getByLabelText(i18n.t('auth.login.password')), 'secret-pass')
  if (remember) await user.click(screen.getByRole('switch'))
  await user.click(screen.getByRole('button', { name: i18n.t('auth.login.submit') }))
  return user
}

describe('LoginPage', () => {
  it('logs in with email and password and goes to the `next` page', async () => {
    let body: unknown
    server.use(http.post('/api/auth/login/', async ({ request }) => {
      body = await request.json()
      return HttpResponse.json<LoginResult>(loggedIn)
    }))
    renderLogin('/login?next=%2Fpages%3Ftab%3Dtrash')

    await submitPassword({ remember: true })

    expect(await screen.findByTestId('location')).toHaveTextContent('/pages?tab=trash')
    expect(body).toEqual({ email: 'ana@example.com', password: 'secret-pass', remember: true })
    expect(useAuthStore.getState().user?.id).toBe(loggedIn.id)
  })

  it.each([
    ['an absolute URL', 'https://evil.example/phish'],
    ['a protocol-relative URL', '//evil.example'],
    ['a backslash trick', '/\\evil.example'],
  ])('ignores a `next` pointing off-site (%s) and goes home', async (_label, next) => {
    server.use(http.post('/api/auth/login/', () => HttpResponse.json<LoginResult>(loggedIn)))
    renderLogin(`/login?next=${encodeURIComponent(next)}`)

    await submitPassword()

    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/$/)
  })

  it('shows the invalid-credentials error with the first-time password hint', async () => {
    server.use(http.post('/api/auth/login/', () =>
      HttpResponse.json({ detail: 'Invalid email or password.', code: 'invalid_credentials' }, { status: 401 })))
    renderLogin()

    await submitPassword()

    expect(await screen.findByText(i18n.t('errors.invalidCredentials'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: hintLinkName() })).toHaveAttribute('href', '/forgot-password')
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('shows the lockout message without the password hint', async () => {
    server.use(http.post('/api/auth/login/', () =>
      HttpResponse.json({ detail: 'Too many failed login attempts.', code: 'locked' }, { status: 429 })))
    renderLogin()

    await submitPassword()

    expect(await screen.findByText(i18n.t('errors.locked'))).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: hintLinkName() })).not.toBeInTheDocument()
  })

  it('asks for the 2FA code and finishes the login with the otp_token', async () => {
    let otpBody: unknown
    server.use(
      http.post('/api/auth/login/', () =>
        HttpResponse.json<LoginResult>({ requires_otp: true, otp_token: 'otp-tok' }, { status: 202 })),
      http.post('/api/auth/login/otp/', async ({ request }) => {
        otpBody = await request.json()
        return HttpResponse.json<AuthUser>(loggedIn)
      }),
    )
    renderLogin()

    const user = await submitPassword()
    // Recovery codes are typed in any case; the backend expects them upper-cased.
    await user.type(await screen.findByLabelText(i18n.t('auth.login.otp.label')), 'abcd 1234')
    await user.click(screen.getByRole('button', { name: i18n.t('auth.login.otp.submit') }))

    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/$/)
    expect(otpBody).toEqual({ otp_token: 'otp-tok', code: 'ABCD1234' })
    expect(useAuthStore.getState().user?.id).toBe(loggedIn.id)
  })

  it('keeps the user on the code step when the 2FA code is wrong', async () => {
    server.use(
      http.post('/api/auth/login/', () =>
        HttpResponse.json<LoginResult>({ requires_otp: true, otp_token: 'otp-tok' }, { status: 202 })),
      http.post('/api/auth/login/otp/', () =>
        HttpResponse.json({ detail: 'Invalid code.', code: 'invalid_otp' }, { status: 400 })),
    )
    renderLogin()

    const user = await submitPassword()
    await user.type(await screen.findByLabelText(i18n.t('auth.login.otp.label')), '000000')
    await user.click(screen.getByRole('button', { name: i18n.t('auth.login.otp.submit') }))

    expect(await screen.findByText(i18n.t('errors.invalidOtp'))).toBeInTheDocument()
    expect(screen.queryByTestId('location')).not.toBeInTheDocument()
    expect(useAuthStore.getState().user).toBeNull()
  })

  it('reads a 2FA token from the URL fragment and removes it from the address bar', async () => {
    // The Google login redirects back with the token in the fragment.
    window.history.replaceState(null, '', '/login?x=1#otp_token=social-otp')
    renderLogin()

    expect(await screen.findByLabelText(i18n.t('auth.login.otp.label'))).toBeInTheDocument()
    expect(window.location.hash).toBe('')
    expect(window.location.search).toBe('?x=1')
  })

  it('enrolls 2FA when the tenant requires it and logs in from the confirm response', async () => {
    const requests = recordRequests()
    server.use(
      http.post('/api/auth/login/', () =>
        HttpResponse.json<LoginResult>({ requires_2fa_setup: true, setup_token: 'setup-tok' }, { status: 202 })),
      http.post('/api/auth/me/2fa/setup/', () =>
        HttpResponse.json<SetupResponse>({ otpauth_uri: 'otpauth://totp/Botlya:ana?secret=ABC' })),
      http.post('/api/auth/me/2fa/confirm/', () =>
        HttpResponse.json<ConfirmResponse>({ recovery_codes: ['AAAA1111', 'BBBB2222'], user: loggedIn })),
    )
    renderLogin()

    await completeTwoFactorSetup(await submitPassword())

    expect(await screen.findByTestId('location')).toHaveTextContent(/^\/$/)
    expect(useAuthStore.getState().user?.id).toBe(loggedIn.id)
    const twoFactorCalls = requests.filter((r) => r.path.startsWith('/auth/me/2fa/'))
    expect(twoFactorCalls.map((r) => r.path)).toEqual(['/auth/me/2fa/setup/', '/auth/me/2fa/confirm/'])
    for (const call of twoFactorCalls) expect(call.headers.get('X-Setup-Token')).toBe('setup-tok')
  })

  it('sends a user who already has a session straight to `next`', async () => {
    renderLogin('/login?next=%2Fteam', http.get('/api/auth/me/', () => HttpResponse.json<AuthUser>(loggedIn)))

    expect(await screen.findByTestId('location')).toHaveTextContent('/team')
  })
})
