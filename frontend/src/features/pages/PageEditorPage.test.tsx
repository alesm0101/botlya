import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { http, HttpResponse } from 'msw'
import { Toaster } from 'sonner'
import i18n from '@/shared/i18n'
import type { Page, PageTranslation } from './api'
import { useAuthStore } from '@/shared/stores/auth'
import { makePage, makePageTranslation, makeUser, makeWorkspace } from '@/test/factories'
import { captureJson, recordRequests, server } from '@/test/server'
import { PagesContext, type PagesContextValue } from './pages-context'
import { PageEditorPage } from './PageEditorPage'

const PAGE = '/api/pages/p1/'

/** Serves the page; `current` is what the next GET returns. */
function servePage(page: Page) {
  const state = { current: page, gets: 0 }
  server.use(
    http.get(PAGE, () => { state.gets += 1; return HttpResponse.json(state.current) }),
    http.get(`${PAGE}translations/trash/`, () => HttpResponse.json([])),
    http.get(`${PAGE}blocks/trash/`, () => HttpResponse.json([])),
  )
  return state
}

function renderEditor() {
  const ctx: PagesContextValue = {
    pages: [],
    loading: false,
    error: null,
    refetch: vi.fn(),
    upsertPage: vi.fn(),
    removePage: vi.fn(),
    defaultLocale: 'en',
    supportedLocales: ['en', 'fr'],
  }
  render(
    <MemoryRouter initialEntries={['/pages/p1']}>
      <Toaster />
      <PagesContext value={ctx}>
        <Routes>
          <Route path="/pages/:id" element={<PageEditorPage />} />
        </Routes>
      </PagesContext>
    </MemoryRouter>,
  )
}

const en = makePageTranslation({ title: 'About us', slug: 'about-us' })
const fr = makePageTranslation({ locale: 'fr', title: 'À propos', slug: 'a-propos' })

async function openEditTranslation() {
  await userEvent.click(await screen.findByRole('button', { name: i18n.t('pages.editor.editTranslation') }))
  return screen.findByRole('dialog', { name: new RegExp(i18n.t('pages.editor.editTranslation')) })
}

async function replace(input: HTMLElement, value: string) {
  await userEvent.clear(input)
  await userEvent.type(input, value)
}

beforeEach(() => {
  const ws = makeWorkspace({ id: 'w1', tenant: 't1', tenant_name: 'Acme' })
  useAuthStore.setState({ user: makeUser({ role: 'admin', theme: 'light' }, { activeWorkspace: ws }) })
})

describe('PageEditorPage', () => {
  it('changes the public URL only after the user confirms it', async () => {
    const page = servePage(makePage({ translations: [en] }))
    const bodies = captureJson('patch', `${PAGE}translations/en/`, (body: Partial<PageTranslation>) =>
      HttpResponse.json<PageTranslation>({ ...en, ...body }))
    const requests = recordRequests()
    renderEditor()

    const dialog = await openEditTranslation()
    await replace(within(dialog).getByLabelText('Slug'), 'team')
    await userEvent.click(within(dialog).getByRole('button', { name: i18n.t('common.save') }))
    let confirm = await screen.findByRole('dialog', { name: i18n.t('pages.slugChangeConfirmTitle') })
    expect(confirm).toHaveTextContent('/about-us → /team')
    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('common.cancel') }))
    expect(requests.filter((r) => r.method === 'PATCH')).toEqual([])

    await userEvent.click(within(dialog).getByRole('button', { name: i18n.t('common.save') }))
    confirm = await screen.findByRole('dialog', { name: i18n.t('pages.slugChangeConfirmTitle') })
    page.current = makePage({ translations: [{ ...en, slug: 'team' }] })
    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('pages.slugChangeConfirmAction') }))

    expect(await screen.findByText('/team')).toBeInTheDocument()
    expect(bodies).toEqual([expect.objectContaining({ slug: 'team', title: 'About us' })])
    // The source locale changed: the page is re-read for siblings that went stale.
    await expect.poll(() => page.gets).toBe(2)
  })

  it('marks an out-of-date translation as published when it is saved', async () => {
    servePage(makePage({ translations: [en, { ...fr, translation_status: 'stale' }] }))
    const bodies = captureJson('patch', `${PAGE}translations/fr/`, (body: Partial<PageTranslation>) =>
      HttpResponse.json<PageTranslation>({ ...fr, ...body }))
    renderEditor()

    await userEvent.click(await screen.findByRole('tab', { name: /FR/ }))
    const dialog = await openEditTranslation()
    await replace(within(dialog).getByLabelText(i18n.t('pages.fields.title')), 'Qui sommes-nous')
    await userEvent.click(within(dialog).getByRole('button', { name: i18n.t('common.save') }))

    await expect.poll(() => bodies).toEqual([
      expect.objectContaining({ title: 'Qui sommes-nous', translation_status: 'published' }),
    ])
    await expect.poll(() => screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the dialog and the edits when saving fails', async () => {
    servePage(makePage({ translations: [en] }))
    server.use(http.patch(`${PAGE}translations/en/`, () => HttpResponse.json({ detail: 'Server error' }, { status: 500 })))
    renderEditor()

    const dialog = await openEditTranslation()
    await replace(within(dialog).getByLabelText(i18n.t('pages.fields.title')), 'About the team')
    await userEvent.click(within(dialog).getByRole('button', { name: i18n.t('common.save') }))

    expect(await screen.findByText(i18n.t('common.saveError'))).toBeInTheDocument()
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByLabelText(i18n.t('pages.fields.title'))).toHaveValue('About the team')
  })

  it('moves a translation to the trash after confirming, never the default one', async () => {
    servePage(makePage({ translations: [en, fr] }))
    let trashed: PageTranslation[] = []
    server.use(
      http.delete(`${PAGE}translations/fr/`, () => { trashed = [fr]; return new HttpResponse(null, { status: 204 }) }),
      http.get(`${PAGE}translations/trash/`, () => HttpResponse.json(trashed)),
    )
    renderEditor()

    // Default locale: no delete action.
    await screen.findByRole('button', { name: i18n.t('pages.editor.editTranslation') })
    expect(screen.queryByRole('button', { name: i18n.t('translations.delete') })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: /FR/ }))
    await userEvent.click(screen.getByRole('button', { name: i18n.t('translations.delete') }))
    const confirm = await screen.findByRole('alertdialog', { name: i18n.t('translations.confirmDeleteTitle', { locale: 'FR' }) })
    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('common.delete') }))

    expect(await screen.findByText(i18n.t('translations.deleted', { locale: 'FR' }))).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /FR/ })).not.toBeInTheDocument()
    // Back on the default locale, and the trash lists the deleted one.
    expect(screen.getByRole('tab', { name: /EN/ })).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('button', { name: i18n.t('translations.trash.restore') })).toBeInTheDocument()
  })
})
