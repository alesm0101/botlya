import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { Toaster } from 'sonner'
import i18n from '@/shared/i18n'
import { listPageTranslationsTrash, restorePageTranslation, type PageTranslation } from '../api'
import { makePageTranslation } from '@/test/factories'
import { captureJson, server } from '@/test/server'
import { TranslationTrashSection } from '@/shared/components/TranslationTrashSection'

// The page editor's wiring, through the real page clients.
const TRASH = '/api/pages/p1/translations/trash/'
const restoreUrl = (locale: string) => `/api/pages/p1/translations/${locale}/restore/`

function serveTrash(...lists: PageTranslation[][]) {
  let call = 0
  server.use(http.get(TRASH, () => HttpResponse.json(lists[Math.min(call++, lists.length - 1)])))
}

function renderSection({ canRestore = true } = {}) {
  const onRestored = vi.fn()
  const load = vi.fn(async () => (await listPageTranslationsTrash('p1'))
    .map((tr) => ({ id: tr.id, locale: tr.locale, title: tr.title })))
  render(<>
    <Toaster />
    <TranslationTrashSection
      refreshKey={0}
      canRestore={canRestore}
      load={load}
      restore={async (locale, override) => { await restorePageTranslation('p1', locale, override) }}
      onRestored={onRestored}
    />
  </>)
  return { onRestored, load }
}

const restoreButtons = () => screen.findAllByRole('button', { name: i18n.t('translations.trash.restore') })

describe('TranslationTrashSection', () => {
  it('lists each locale once, newest version first, and restores it', async () => {
    serveTrash(
      [
        makePageTranslation({ id: 'fr-new', locale: 'fr', title: 'À propos v2' }),
        makePageTranslation({ id: 'fr-old', locale: 'fr', title: 'À propos v1' }),
        makePageTranslation({ id: 'de', locale: 'de', title: 'Über uns' }),
      ],
      [makePageTranslation({ id: 'de', locale: 'de', title: 'Über uns' })],
    )
    const bodies = captureJson('post', restoreUrl('fr'), () => HttpResponse.json(makePageTranslation({ locale: 'fr' })))
    const { onRestored } = renderSection()

    const buttons = await restoreButtons()
    expect(buttons).toHaveLength(2)
    expect(screen.getByText('À propos v2')).toBeInTheDocument()
    expect(screen.queryByText('À propos v1')).not.toBeInTheDocument()

    await userEvent.click(buttons[0])

    await expect.poll(() => onRestored.mock.calls).toEqual([['fr']])
    expect(bodies).toEqual([{ override: false }])
    expect(await screen.findByText(i18n.t('translations.trash.restored', { locale: 'FR' }))).toBeInTheDocument()
    // Re-synced from the server: only the other locale is left.
    await expect.poll(() => screen.queryByText('À propos v2')).toBeNull()
    expect(screen.getByText('Über uns')).toBeInTheDocument()
  })

  it('restores with a new slug only after the user accepts the slug conflict', async () => {
    serveTrash([makePageTranslation({ locale: 'fr', title: 'Accueil', slug: 'accueil' })], [])
    const bodies = captureJson('post', restoreUrl('fr'), (body: { override: boolean }) => body.override
      ? HttpResponse.json(makePageTranslation({ locale: 'fr', slug: 'accueil-2' }))
      : HttpResponse.json(
          { code: 'slug_conflict', conflicts: [{ locale: 'fr', slug: 'accueil', held_by: 'p2' }] },
          { status: 409 },
        ))
    const { onRestored } = renderSection()

    await userEvent.click((await restoreButtons())[0])
    const confirm = await screen.findByRole('alertdialog', { name: i18n.t('translations.trash.conflictTitle') })
    expect(confirm).toHaveTextContent(i18n.t('translations.trash.conflictDescription', { slugs: '/accueil' }))
    expect(onRestored).not.toHaveBeenCalled()

    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('translations.trash.restoreAnyway') }))

    await expect.poll(() => onRestored.mock.calls).toEqual([['fr']])
    expect(bodies).toEqual([{ override: false }, { override: true }])
  })

  it('keeps the translation in the trash when its locale was recreated', async () => {
    serveTrash([makePageTranslation({ locale: 'fr', title: 'Accueil' })])
    server.use(http.post(restoreUrl('fr'), () => HttpResponse.json(
      { code: 'locale_conflict', detail: "A live translation for locale 'fr' already exists." },
      { status: 409 },
    )))
    const { onRestored } = renderSection()

    await userEvent.click((await restoreButtons())[0])

    expect(await screen.findByText(i18n.t('translations.trash.localeConflict', { locale: 'FR' }))).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onRestored).not.toHaveBeenCalled()
    expect(screen.getByText('Accueil')).toBeInTheDocument()
    expect((await restoreButtons())[0]).toBeEnabled()
  })

  it('does not ask for the trash without restore permission', () => {
    const { load } = renderSection({ canRestore: false })

    // The fetch effect has run by the time render returns.
    expect(load).not.toHaveBeenCalled()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
