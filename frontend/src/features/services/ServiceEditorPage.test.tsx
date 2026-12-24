import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { http, HttpResponse } from 'msw'
import { Toaster } from 'sonner'
import i18n from '@/shared/i18n'
import { useAuthStore } from '@/shared/stores/auth'
import { useWorkspaceStore } from '@/shared/stores/workspace'
import { makeService, makeServiceTranslation, makeUser, makeWorkspace } from '@/test/factories'
import { server } from '@/test/server'
import { ServiceEditorPage } from './ServiceEditorPage'

const SERVICE = '/api/services/s1/'

function renderEditor() {
  const ws = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme', supported_locales: ['en'] })
  useWorkspaceStore.setState({ workspaces: [ws], activeId: 'w1' })
  useAuthStore.setState({ user: makeUser({ role: 'admin', theme: 'light' }, { activeWorkspace: ws }) })
  server.use(
    http.get(SERVICE, () => HttpResponse.json(makeService({ translations: [makeServiceTranslation({ slug: 'massage' })] }))),
    http.get('/api/services/categories/', () => HttpResponse.json([])),
    http.get(`${SERVICE}translations/trash/`, () => HttpResponse.json([])),
  )
  render(
    <MemoryRouter initialEntries={['/services/s1']}>
      <Toaster />
      <Routes>
        <Route path="/services/:id" element={<ServiceEditorPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ServiceEditorPage', () => {
  it('shows why the backend rejected a new slug and keeps the edits', async () => {
    server.use(http.patch(`${SERVICE}translations/en/`, () => HttpResponse.json(
      { slug: ['A service with this slug already exists.'] }, { status: 400 },
    )))
    renderEditor()

    await userEvent.click(await screen.findByRole('button', { name: i18n.t('services.editor.editTranslation') }))
    const dialog = await screen.findByRole('dialog', { name: new RegExp(i18n.t('services.editor.editTranslation')) })
    const slug = within(dialog).getByLabelText('Slug')
    await userEvent.clear(slug)
    await userEvent.type(slug, 'spa')
    await userEvent.click(within(dialog).getByRole('button', { name: i18n.t('common.save') }))
    const confirm = await screen.findByRole('dialog', { name: i18n.t('services.slugChangeConfirmTitle') })
    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('services.slugChangeConfirmAction') }))

    expect(await screen.findByText('A service with this slug already exists.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Slug')).toHaveValue('spa')
  })
})
