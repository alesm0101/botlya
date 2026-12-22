import { describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import i18n from '@/i18n'
import type { AuthUser } from '@/lib/auth'
import { useAuthStore } from '@/stores/auth'
import { makeUser } from '@/test/factories'
import { realSleep, recordRequests, server } from '@/test/server'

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
