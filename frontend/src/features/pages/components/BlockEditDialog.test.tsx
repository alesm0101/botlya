import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import i18n from '@/shared/i18n'
import type { PageBlock, PageBlockTranslation } from '../api'
import { makeBlock, makeBlockTranslation } from '@/test/factories'
import { captureJson, server } from '@/test/server'
import { BlockEditDialog, type BlockEditTarget } from './BlockEditDialog'

const BLOCKS = '/api/pages/p1/blocks/'

function renderDialog(target: BlockEditTarget) {
  const onSaved = vi.fn<(block: PageBlock) => void>()
  const onClose = vi.fn()
  render(<BlockEditDialog target={target} pageId="p1" locale="en" onClose={onClose} onSaved={onSaved} />)
  return { onSaved, onClose }
}

const field = (key: string) => screen.getByLabelText(i18n.t(key))
// find: after a failed save the button is back once the request settles.
const save = async () => userEvent.click(await screen.findByRole('button', { name: i18n.t('common.save') }))
const cancel = () => userEvent.click(screen.getByRole('button', { name: i18n.t('common.cancel') }))

/** The saved block's content in `en`, as the parent was last told. */
const lastSavedContent = (onSaved: ReturnType<typeof renderDialog>['onSaved']) =>
  onSaved.mock.lastCall?.[0].translations.find((tr) => tr.locale === 'en')?.content

beforeEach(() => {
  // The link picker lists pages and services to link to.
  const empty = { count: 0, next: null, previous: null, results: [] }
  server.use(
    http.get('/api/pages/', () => HttpResponse.json(empty)),
    http.get('/api/services/', () => HttpResponse.json(empty)),
  )
})

describe('BlockEditDialog', () => {
  it('creates a new block, then its translation for the current locale', async () => {
    const blockBodies = captureJson('post', BLOCKS, () => HttpResponse.json<PageBlock>(makeBlock({ id: 'b9' }), { status: 201 }))
    const trBodies = captureJson('post', `${BLOCKS}b9/translations/`, (body: { content: Record<string, unknown> }) =>
      HttpResponse.json<PageBlockTranslation>(makeBlockTranslation(body.content), { status: 201 }))
    const { onSaved, onClose } = renderDialog({ kind: 'new', type: 'text' })

    await userEvent.type(field('pages.blocks.fields.body'), 'Hello')
    await save()

    await expect.poll(() => onClose.mock.calls.length).toBe(1)
    expect(blockBodies).toEqual([{ block_type: 'text', order: 9999 }])
    expect(trBodies).toEqual([{ locale: 'en', content: { body: 'Hello' } }])
    expect(onSaved.mock.lastCall?.[0].id).toBe('b9')
    expect(lastSavedContent(onSaved)).toEqual({ body: 'Hello' })
  })

  it('retries only the translation when it failed after the block was created', async () => {
    const blockBodies = captureJson('post', BLOCKS, () => HttpResponse.json<PageBlock>(makeBlock({ id: 'b9' }), { status: 201 }))
    const trBodies: unknown[] = captureJson('post', `${BLOCKS}b9/translations/`, (body: { content: Record<string, unknown> }) =>
      trBodies.length === 1
        ? HttpResponse.json({ detail: 'Server error' }, { status: 500 })
        : HttpResponse.json<PageBlockTranslation>(makeBlockTranslation(body.content), { status: 201 }))
    const { onSaved, onClose } = renderDialog({ kind: 'new', type: 'text' })

    await userEvent.type(field('pages.blocks.fields.body'), 'Hello')
    await save()
    // The block exists even though its translation failed: the list shows it.
    await expect.poll(() => onSaved.mock.calls.length).toBe(1)
    expect(onClose).not.toHaveBeenCalled()

    await save()

    await expect.poll(() => onClose.mock.calls.length).toBe(1)
    expect(blockBodies).toHaveLength(1)
    expect(trBodies).toHaveLength(2)
    expect(lastSavedContent(onSaved)).toEqual({ body: 'Hello' })
  })

  it('saves list items in their new order and drops the empty ones', async () => {
    const block = makeBlock({
      block_type: 'faq',
      translations: [makeBlockTranslation({
        items: [{ question: 'Q1', answer: 'A1' }, { question: 'Q2', answer: 'A2' }],
      })],
    })
    const bodies = captureJson('patch', `${BLOCKS}b1/translations/en/`, (body: { content: Record<string, unknown> }) =>
      HttpResponse.json<PageBlockTranslation>(makeBlockTranslation(body.content)))
    const { onSaved } = renderDialog({ kind: 'edit', block })

    await userEvent.click(screen.getAllByRole('button', { name: i18n.t('common.moveDown') })[0])
    await userEvent.click(screen.getByRole('button', { name: i18n.t('pages.blocks.addQuestion') }))
    const questions = screen.getAllByLabelText(i18n.t('pages.blocks.fields.question'))
    expect(questions.map((q) => (q as HTMLInputElement).value)).toEqual(['Q2', 'Q1', ''])
    await userEvent.type(questions[1], '  ')
    await save()

    await expect.poll(() => bodies).toEqual([{
      content: { items: [{ question: 'Q2', answer: 'A2' }, { question: 'Q1', answer: 'A1' }] },
    }])
    await expect.poll(() => lastSavedContent(onSaved)).toEqual(bodies[0].content)
  })

  it('keeps the legacy gallery image list when saving the button text', async () => {
    const legacy = ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg']
    const block = makeBlock({
      block_type: 'gallery',
      translations: [makeBlockTranslation({ images: legacy })],
    })
    const bodies = captureJson('patch', `${BLOCKS}b1/translations/en/`, (body: { content: Record<string, unknown> }) =>
      HttpResponse.json<PageBlockTranslation>(makeBlockTranslation(body.content)))
    renderDialog({ kind: 'edit', block })

    await userEvent.type(field('linkPicker.label'), 'See more')
    await save()

    await expect.poll(() => bodies).toEqual([{
      content: { images: legacy, cta_label: 'See more', cta_url: '' },
    }])
  })

  it('asks before discarding unsaved changes, and keeps them on "Keep editing"', async () => {
    const { onClose } = renderDialog({ kind: 'new', type: 'text' })

    await userEvent.type(field('pages.blocks.fields.body'), 'Draft text')
    await cancel()
    const confirm = await screen.findByRole('alertdialog', { name: i18n.t('pages.discardChangesTitle') })
    await userEvent.click(within(confirm).getByRole('button', { name: i18n.t('pages.discardChangesKeep') }))

    expect(onClose).not.toHaveBeenCalled()
    expect(field('pages.blocks.fields.body')).toHaveValue('Draft text')

    await cancel()
    await userEvent.click(await screen.findByRole('button', { name: i18n.t('pages.discardChangesLeave') }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('closes without asking when nothing changed', async () => {
    const { onClose } = renderDialog({
      kind: 'edit',
      block: makeBlock({ translations: [makeBlockTranslation({ body: 'Saved' })] }),
    })

    await cancel()

    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
