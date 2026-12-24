import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { AuthUser } from '@/shared/api/auth'
import { useAuthStore } from '@/shared/stores/auth'
import { useWorkspaceStore } from '@/shared/stores/workspace'
import { makeUser, makeWorkspace } from '@/test/factories'
import { noSession, realSleep, recordRequests, server } from '@/test/server'

function serveMe(user: AuthUser) {
  // A fixed theme: 'system' reads matchMedia, which jsdom lacks.
  user = { ...user, theme: 'light' }
  server.use(
    http.get('/api/auth/me/', () => HttpResponse.json(user)),
    http.get('/api/workspaces/', () => HttpResponse.json([])),
    http.patch('/api/auth/locale/', async ({ request }) => HttpResponse.json(await request.json())),
  )
}

const localePatches = (requests: ReturnType<typeof recordRequests>) =>
  requests.filter((r) => r.method === 'PATCH' && r.path === '/auth/locale/')

describe('auth store: UI language', () => {
  it('saves the language the app is showing when the account has none', async () => {
    await i18n.changeLanguage('es')
    serveMe(makeUser({ ui_locale: null }))
    const requests = recordRequests()

    await useAuthStore.getState().fetchUser()
    await realSleep(20)

    expect(localePatches(requests)).toHaveLength(1)
    expect(useAuthStore.getState().user?.ui_locale).toBe('es')
  })

  it("applies the account's saved language and doesn't save it again", async () => {
    await i18n.changeLanguage('en')
    serveMe(makeUser({ ui_locale: 'es' }))
    const requests = recordRequests()

    await useAuthStore.getState().fetchUser()
    await realSleep(20)

    expect(i18n.language).toBe('es')
    expect(localePatches(requests)).toHaveLength(0)
  })

  it("never saves a language on an impersonated user's account", async () => {
    await i18n.changeLanguage('es')
    serveMe(makeUser({ ui_locale: null, is_hijacked: true }))
    const requests = recordRequests()

    await useAuthStore.getState().fetchUser()
    await realSleep(20)

    expect(localePatches(requests)).toHaveLength(0)
    expect(useAuthStore.getState().user?.ui_locale).toBeNull()
  })
})

describe('auth store: session', () => {
  it('forgets the user and their workspaces on logout', async () => {
    const ws = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme' })
    useAuthStore.setState({ user: makeUser({}, { activeWorkspace: ws }) })
    useWorkspaceStore.setState({ workspaces: [ws], activeId: 'w1', fetched: true })
    localStorage.setItem('ui_locale', 'es')
    server.use(http.post('/api/auth/logout/', () => HttpResponse.json({ detail: 'Logged out.' })))

    await useAuthStore.getState().logout()

    expect(useAuthStore.getState().user).toBeNull()
    // The next person on this browser must not see the previous tenant's workspaces.
    expect(useWorkspaceStore.getState()).toMatchObject({ workspaces: [], activeId: null, fetched: false })
    expect(localStorage.getItem('ui_locale')).toBeNull()
  })

  it('ends up logged out, without loading workspaces, when there is no session', async () => {
    server.use(noSession)
    const requests = recordRequests()

    await useAuthStore.getState().fetchUser()

    expect(useAuthStore.getState()).toMatchObject({ user: null, initializing: false })
    expect(requests.map((r) => r.path)).toEqual(['/auth/me/'])
  })

  it('keeps the error code of a failed login for the page to explain', async () => {
    server.use(http.post('/api/auth/login/', () => HttpResponse.json(
      { detail: 'Invalid email or password.', code: 'invalid_credentials' }, { status: 401 },
    )))

    await expect(useAuthStore.getState().login('ana@example.com', 'wrong')).rejects.toMatchObject({ status: 401 })

    expect(useAuthStore.getState()).toMatchObject({ user: null, loading: false, errorCode: 'invalid_credentials' })
  })
})
