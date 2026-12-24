import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { http, HttpResponse } from 'msw'
import type { AuthUser } from '@/shared/api/auth'
import type { Workspace } from '@/shared/api/workspaces'
import { makeUser, makeWorkspace } from '@/test/factories'
import { LocationProbe } from '@/test/router'
import { server } from '@/test/server'
import { AuthGuard } from './AuthGuard'

function renderProtected() {
  render(
    <MemoryRouter initialEntries={['/team']}>
      <Routes>
        <Route element={<AuthGuard />}>
          <Route path="/team" element={<p>Team page</p>} />
        </Route>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AuthGuard', () => {
  it('sends a visitor without a session to /login', async () => {
    server.use(http.get('/api/auth/me/', () =>
      HttpResponse.json({ detail: 'Authentication credentials were not provided.' }, { status: 403 })))
    renderProtected()

    expect(await screen.findByTestId('location')).toHaveTextContent('/login')
    expect(screen.queryByText('Team page')).not.toBeInTheDocument()
  })

  it('shows the protected page once the session is confirmed', async () => {
    const acme = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme' })
    server.use(
      http.get('/api/auth/me/', () =>
        HttpResponse.json<AuthUser>(makeUser({ ui_locale: 'en', theme: 'light' }, { activeWorkspace: acme }))),
      http.get('/api/workspaces/', () => HttpResponse.json<Workspace[]>([acme])),
    )
    renderProtected()

    expect(await screen.findByText('Team page')).toBeInTheDocument()
  })
})
