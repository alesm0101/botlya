import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { http, HttpResponse } from 'msw'
import { Toaster } from 'sonner'
import i18n from '@/shared/i18n'
import type { Workspace } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { useWorkspaceStore } from '@/shared/stores/workspace'
import { makeUser, makeWorkspace } from '@/test/factories'
import { LocationProbe } from '@/test/router'
import { captureJson, recordRequests, server } from '@/test/server'
import { SettingsPage } from './SettingsPage'

const sales = makeWorkspace({
  id: 'w1', tenant: 't1', tenant_name: 'Acme', name: 'Sales',
  default_locale: 'en', supported_locales: ['en', 'es', 'fr'], locales_with_content: ['en', 'es'],
})
const support = makeWorkspace({ id: 'w2', tenant: 't1', tenant_name: 'Acme', name: 'Support' })

/** Serves the workspace (GET), as the page refreshes it on mount and after saves. */
function serveWorkspace(ws: Workspace) {
  server.use(http.get(`/api/workspaces/${ws.id}/`, () => HttpResponse.json(ws)))
}

function renderSettings({ owner = false, entry = '/settings' } = {}) {
  useWorkspaceStore.setState({ workspaces: [sales, support], activeId: 'w1', fetched: true })
  useAuthStore.setState({
    user: makeUser({ role: 'admin', is_tenant_owner: owner, theme: 'light' }, { activeWorkspace: sales }),
  })
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Toaster />
      <Routes>
        <Route path="/settings" element={<><SettingsPage /><LocationProbe /></>} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

const removeButton = (label: string) =>
  screen.getByRole('button', { name: i18n.t('settings.languages.removeLocale', { locale: label }) })

describe('SettingsPage', () => {
  it('only lets unused, non-default languages be removed', async () => {
    serveWorkspace(sales)
    const bodies = captureJson('patch', '/api/workspaces/w1/', () => HttpResponse.json({ ...sales, supported_locales: ['en', 'es'] }))
    renderSettings()

    await screen.findByText('Français')
    expect(removeButton('English')).toBeDisabled() // the default
    expect(removeButton('Español')).toBeDisabled() // has content
    await userEvent.click(removeButton('Français'))

    await expect.poll(() => bodies).toEqual([{ supported_locales: ['en', 'es'], default_locale: 'en' }])
    await expect.poll(() => screen.queryByText('Français')).toBeNull()
  })

  it('puts the language back when the backend refuses to remove it', async () => {
    serveWorkspace(sales)
    server.use(http.patch('/api/workspaces/w1/', () => HttpResponse.json(
      { supported_locales: ['Locale "fr" has content.'] }, { status: 400 },
    )))
    renderSettings()

    await screen.findByText('Français')
    await userEvent.click(removeButton('Français'))

    expect(await screen.findByText(i18n.t('settings.languages.removeRejected'))).toBeInTheDocument()
    expect(screen.getByText('Français')).toBeInTheDocument()
  })

  it('deletes the workspace only after its name is typed, then lands in another one', async () => {
    serveWorkspace(sales)
    serveWorkspace(support) // the page refreshes the workspace it lands in
    const requests = recordRequests()
    server.use(
      http.delete('/api/workspaces/w1/', () => new HttpResponse(null, { status: 204 })),
      http.post('/api/workspaces/w2/activate/', () => HttpResponse.json({
        user: makeUser({ role: 'admin', is_tenant_owner: true, theme: 'light' }, { activeWorkspace: support }),
      })),
      http.get('/api/workspaces/', () => HttpResponse.json([support])),
    )
    renderSettings({ owner: true })

    await userEvent.click(await screen.findByRole('button', { name: i18n.t('settings.danger.deleteAction') }))
    const confirm = await screen.findByRole('alertdialog', { name: i18n.t('settings.danger.confirmTitle') })
    const deleteButton = within(confirm).getByRole('button', { name: i18n.t('settings.danger.deleteAction') })
    const nameInput = within(confirm).getByLabelText(i18n.t('settings.danger.confirmTypePrompt', { name: 'Sales' }))
    await userEvent.type(nameInput, 'Sale')
    expect(deleteButton).toBeDisabled()
    await userEvent.type(nameInput, 's')
    await userEvent.click(deleteButton)

    await expect.poll(() => screen.getByTestId('location').textContent).toBe('/')
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(expect.arrayContaining([
      'DELETE /workspaces/w1/', 'POST /workspaces/w2/activate/',
    ]))
    expect(useWorkspaceStore.getState().activeId).toBe('w2')
  })

  it('hides the danger zone and the platform tab from a workspace admin', async () => {
    serveWorkspace(sales)
    renderSettings({ entry: '/settings?tab=platform' })

    await screen.findByText('Français')
    expect(screen.queryByRole('button', { name: i18n.t('settings.danger.deleteAction') })).not.toBeInTheDocument()
    // The bookmarked platform tab is dropped from the URL.
    await expect.poll(() => screen.getByTestId('location').textContent).toBe('/settings')
  })
})
