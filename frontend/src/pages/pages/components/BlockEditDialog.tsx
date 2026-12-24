import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  createBlock, updateBlock, createBlockTranslation, updateBlockTranslation,
  type BlockType, type PageBlock, type PageBlockGalleryImage,
} from '@/lib/pages'
import { readApiError } from '@/lib/api'
import { LinkPicker, useLinkDestinations } from '@/components/blocks'
import { GalleryImagesEditor } from './GalleryImagesEditor'
import { BlockImageSection } from './BlockImageSection'

export type BlockEditTarget =
  | { kind: 'edit'; block: PageBlock }
  | { kind: 'new'; type: BlockType }

interface Props {
  target: BlockEditTarget
  pageId: string
  locale: string
  onClose: () => void
  onSaved: (block: PageBlock) => void
}

interface ContentItem { first: string; second: string; _clientId: string }

interface ContentState {
  title: string
  body: string
  caption: string
  alt: string
  cta_label: string
  cta_url: string
  items: ContentItem[]
}

const emptyState: ContentState = {
  title: '', body: '', caption: '', alt: '',
  cta_label: '', cta_url: '',
  items: [],
}

function itemKeysFor(type: BlockType): { first: string; second: string } {
  if (type === 'faq') return { first: 'question', second: 'answer' }
  if (type === 'testimonials') return { first: 'text', second: 'author' }
  return { first: 'title', second: 'description' }
}

function stateFromContent(type: BlockType, content: Record<string, unknown>): ContentState {
  const str = (key: string) => typeof content[key] === 'string' ? (content[key]) : ''
  const itemsArr = Array.isArray(content.items) ? content.items as Array<Record<string, unknown>> : []
  const keys = itemKeysFor(type)
  return {
    title: str('title'),
    body: str('body'),
    caption: str('caption'),
    alt: str('alt'),
    cta_label: str('cta_label') || str('link_label'),
    cta_url: str('cta_url') || str('link_url') || str('booking_url'),
    items: itemsArr.map((i) => ({
      first: typeof i[keys.first] === 'string' ? (i[keys.first] as string) : '',
      second: typeof i[keys.second] === 'string' ? (i[keys.second] as string) : '',
      _clientId: crypto.randomUUID(),
    })),
  }
}

function contentFromState(
  type: BlockType,
  s: ContentState,
  existingContent?: Record<string, unknown>,
): Record<string, unknown> {
  const cta = (s.cta_label || s.cta_url) ? { cta_label: s.cta_label, cta_url: s.cta_url } : {}
  switch (type) {
    case 'text':
      return { body: s.body, ...cta }
    case 'image':
      return { alt: s.alt, caption: s.caption, ...cta }
    case 'hero':
      return { title: s.title, body: s.body, ...cta }
    case 'cta':
    case 'booking':
      return { title: s.title, body: s.body, cta_label: s.cta_label, booking_url: s.cta_url }
    case 'gallery': {
      // Preserve the legacy `content.images` URL list. The new
      // PageBlockGalleryImage model is the source of truth, and the public
      // renderer overwrites this key at response time, but the plan calls
      // for keeping the legacy JSON untouched until a future cleanup
      // ticket strips it. Dropping it here would silently nuke pre-migration
      // data on the next save of any unrelated CTA field.
      const legacy = existingContent && Array.isArray(existingContent.images)
        ? { images: existingContent.images }
        : {}
      return { ...legacy, ...cta }
    }
    case 'faq':
    case 'highlights':
    case 'testimonials': {
      const keys = itemKeysFor(type)
      const items = s.items.flatMap((i) => {
        const first = i.first.trim()
        const second = i.second.trim()
        return (first || second)
          ? [{ [keys.first]: first, [keys.second]: second }]
          : []
      })
      return { items, ...cta }
    }
    default:
      return { ...cta }
  }
}

export function BlockEditDialog({
  target, pageId, locale, onClose, onSaved,
}: Props) {
  const { t } = useTranslation()
  const blockType = target.kind === 'edit' ? target.block.block_type : target.type
  const existingTranslation = target.kind === 'edit'
    ? target.block.translations.find((tr) => tr.locale === locale)
    : undefined
  const translationContent = existingTranslation?.content

  // Bootstrapped once from props on mount. Parent uses `key=<id>:<locale>`
  // to remount when switching blocks/locales, which gives us fresh state
  // without a reset effect.
  const [state, setState] = useState<ContentState>(() =>
    target.kind === 'edit' && existingTranslation
      ? stateFromContent(blockType, existingTranslation.content)
      : { ...emptyState },
  )
  const [saving, setSaving] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [imageFile, setImageFile] = useState<File | null>(null)
  // Block-level snapshot used by BlockImageSection and as the gallery
  // source-of-truth. Initialized from the target once on mount; later
  // updates flow through `handleSaved`.
  const [currentBlock, setCurrentBlock] = useState<PageBlock | null>(
    target.kind === 'edit' ? target.block : null,
  )

  const linkDestinations = useLinkDestinations()
  const fieldId = useId()
  // A new block takes two requests (block, then its translation). If the
  // translation fails the block already exists: keep it so a retry sends only
  // the translation instead of creating a duplicate block (plus the image,
  // if a different one was picked since).
  const created = useRef<{ block: PageBlock; image: File | null } | null>(null)

  // Hold the blob URL in state so the cleanup effect runs deterministically
  // when the picked file changes or the dialog unmounts. useMemo is not a
  // lifecycle hook — React may discard its cache without invoking cleanup,
  // leaking the URL.
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(imageFile)
    setImagePreviewUrl(url)
    return () => { URL.revokeObjectURL(url) }
  }, [imageFile])

  // Freeze the dirty-check baseline at mount. stateFromContent is NOT pure
  // (it mints crypto.randomUUID() per item for _clientId), so recomputing
  // every render would make `dirty` permanently true for blocks with items.
  // Parent uses key={blockId:locale} → this snapshot always reflects the
  // state at open time.
  const [initialForDirty] = useState<ContentState>(() =>
    target.kind === 'edit' && existingTranslation
      ? stateFromContent(blockType, existingTranslation.content)
      : { ...emptyState },
  )
  const dirty = JSON.stringify(state) !== JSON.stringify(initialForDirty) || imageFile !== null
  const supportsImage = blockType === 'image' || blockType === 'hero'

  const handleClose = () => {
    if (dirty) setDiscardOpen(true)
    else onClose()
  }

  const submit = async () => {
    setSaving(true)
    try {
      const content = contentFromState(blockType, state, translationContent)
      if (target.kind === 'new') {
        let block: PageBlock
        if (!created.current) {
          block = await createBlock(pageId, { block_type: blockType, order: 9999 }, imageFile)
          created.current = { block, image: imageFile }
          // Listed right away: it exists even if the translation fails next.
          handleSaved(block)
        } else if (imageFile && imageFile !== created.current.image) {
          block = await updateBlock(pageId, created.current.block.id, {}, imageFile)
          created.current = { block, image: imageFile }
          handleSaved(block)
        } else {
          // Retry: start from the latest snapshot, which carries gallery or
          // image edits made after the failed attempt.
          block = currentBlock ?? created.current.block
        }
        const tr = await createBlockTranslation(pageId, block.id, { locale, content })
        handleSaved({ ...block, translations: [...(block.translations ?? []), tr] })
        toast.success(t('pages.blocks.created', { defaultValue: 'Block created' }))
      } else {
        const block = target.block
        // If an image was picked, patch the canonical block first.
        const updatedBlock = imageFile
          ? await updateBlock(pageId, block.id, {}, imageFile)
          : block
        const tr = existingTranslation
          ? await updateBlockTranslation(pageId, block.id, locale, { content })
          : await createBlockTranslation(pageId, block.id, { locale, content })
        const nextTranslations = existingTranslation
          ? updatedBlock.translations.map((x) => (x.locale === tr.locale ? tr : x))
          : [...updatedBlock.translations, tr]
        handleSaved({ ...updatedBlock, translations: nextTranslations })
        toast.success(t('common.saved', { defaultValue: 'Saved' }))
      }
      onClose()
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSaving(false)
    }
  }

  const update = <K extends keyof ContentState>(key: K, value: ContentState[K]) =>
    setState((prev) => ({ ...prev, [key]: value }))

  // Single source of truth for "the block changed" — update local snapshot
  // and notify the parent so its blocks list stays in sync.
  const handleSaved = (block: PageBlock) => {
    setCurrentBlock(block)
    onSaved(block)
  }

  // Owns the gallery images via `currentBlock.gallery_images`. The child
  // editor reads them as a controlled prop and asks us to mutate via this
  // functional setter, mirroring useState's API so optimistic updates +
  // rollbacks chain correctly off the most-recent snapshot.
  const setGalleryImages = (
    updater: (prev: PageBlockGalleryImage[]) => PageBlockGalleryImage[],
  ) => {
    setCurrentBlock((prev) => {
      if (!prev) return prev
      const next = { ...prev, gallery_images: updater(prev.gallery_images ?? []) }
      // Defer the parent notification to a microtask so we don't call
      // setState (in the parent) during this setState updater.
      queueMicrotask(() => onSaved(next))
      return next
    })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="cmp-block-edit-dialog sm:max-w-lg flex flex-col max-h-[90vh] gap-0 p-0">
        <DialogHeader className="shrink-0 p-4 pb-3 border-b">
          <DialogTitle>
            {target.kind === 'new'
              ? t('pages.blocks.newTitle', { type: blockType, defaultValue: 'New {{type}} block' })
              : t('pages.blocks.editTitle', { type: blockType, defaultValue: 'Edit {{type}} block' })}
            {' — '}{locale.toUpperCase()}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-4 space-y-3">
          <BlockImageSection
            pageId={pageId}
            block={currentBlock}
            supportsImage={supportsImage}
            imageFile={imageFile}
            setImageFile={setImageFile}
            imagePreviewUrl={imagePreviewUrl}
            onSaved={handleSaved}
          />
          {(blockType === 'hero' || blockType === 'cta' || blockType === 'booking') && (
            <div className="space-y-1.5">
              <Label htmlFor={`${fieldId}-title`}>{t('pages.fields.title', { defaultValue: 'Title' })}</Label>
              <Input id={`${fieldId}-title`} value={state.title} onChange={(e) => update('title', e.target.value)} />
            </div>
          )}
          {(blockType === 'text' || blockType === 'hero' || blockType === 'cta' || blockType === 'booking') && (
            <div className="space-y-1.5">
              <Label htmlFor={`${fieldId}-body`}>
                {t('pages.blocks.fields.body', { defaultValue: 'Body' })}
              </Label>
              <Textarea id={`${fieldId}-body`} rows={5} value={state.body} onChange={(e) => update('body', e.target.value)} />
            </div>
          )}
          {blockType === 'image' && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`${fieldId}-alt`}>{t('pages.blocks.fields.alt', { defaultValue: 'Alt text' })}</Label>
                <Input id={`${fieldId}-alt`} value={state.alt} onChange={(e) => update('alt', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${fieldId}-caption`}>{t('pages.blocks.fields.caption', { defaultValue: 'Caption' })}</Label>
                <Input id={`${fieldId}-caption`} value={state.caption} onChange={(e) => update('caption', e.target.value)} />
              </div>
            </>
          )}
          {blockType === 'gallery' && currentBlock && (
            <GalleryImagesEditor
              pageId={pageId}
              blockId={currentBlock.id}
              locale={locale}
              images={currentBlock.gallery_images ?? []}
              setImages={setGalleryImages}
            />
          )}
          {blockType === 'gallery' && target.kind === 'new' && (
            <p className="rounded-md border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
              {t('pages.gallery.createFirst', {
                defaultValue: 'Save this block first, then re-open it to upload images.',
              })}
            </p>
          )}
          {(blockType === 'faq' || blockType === 'highlights' || blockType === 'testimonials') && (() => {
            const labels: Record<string, { first: string; second: string; secondMultiline: boolean; firstMultiline: boolean; addLabel: string }> = {
              faq: {
                first: t('pages.blocks.fields.question', { defaultValue: 'Question' }),
                second: t('pages.blocks.fields.answer', { defaultValue: 'Answer' }),
                firstMultiline: false, secondMultiline: true,
                addLabel: t('pages.blocks.addQuestion', { defaultValue: 'Add question' }),
              },
              highlights: {
                first: t('pages.blocks.fields.highlightTitle', { defaultValue: 'Title' }),
                second: t('pages.blocks.fields.highlightDescription', { defaultValue: 'Description' }),
                firstMultiline: false, secondMultiline: true,
                addLabel: t('pages.blocks.addHighlight', { defaultValue: 'Add highlight' }),
              },
              testimonials: {
                first: t('pages.blocks.fields.testimonialQuote', { defaultValue: 'Quote' }),
                second: t('pages.blocks.fields.testimonialAuthor', { defaultValue: 'Author' }),
                firstMultiline: true, secondMultiline: false,
                addLabel: t('pages.blocks.addTestimonial', { defaultValue: 'Add testimonial' }),
              },
            }
            const cfg = labels[blockType]
            const moveItem = (idx: number, delta: -1 | 1) => {
              const next = [...state.items]
              const targetIdx = idx + delta
              if (targetIdx < 0 || targetIdx >= next.length) return
              ;[next[idx], next[targetIdx]] = [next[targetIdx], next[idx]]
              update('items', next)
            }
            const updateItem = (idx: number, key: 'first' | 'second', value: string) => {
              const next = state.items.map((it, i) => i === idx ? { ...it, [key]: value } : it)
              update('items', next)
            }
            const removeItem = (idx: number) =>
              update('items', state.items.filter((_, i) => i !== idx))
            const addItem = () =>
              update('items', [...state.items, { first: '', second: '', _clientId: crypto.randomUUID() }])
            return (
              <div className="space-y-3">
                {state.items.length === 0 && (
                  <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                    {t('pages.blocks.itemsEmpty', {
                      defaultValue: 'No items yet. Click below to add one.',
                    })}
                  </p>
                )}
                {state.items.map((item, idx) => {
                  const firstId = `${fieldId}-${item._clientId}-first`
                  const secondId = `${fieldId}-${item._clientId}-second`
                  return (
                  <div key={item._clientId} className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        #{idx + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button" variant="ghost" size="icon-sm"
                          disabled={idx === 0}
                          onClick={() => moveItem(idx, -1)}
                          aria-label={t('common.moveUp', { defaultValue: 'Move up' })}
                        >
                          <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button" variant="ghost" size="icon-sm"
                          disabled={idx === state.items.length - 1}
                          onClick={() => moveItem(idx, 1)}
                          aria-label={t('common.moveDown', { defaultValue: 'Move down' })}
                        >
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button" variant="ghost" size="icon-sm"
                          onClick={() => removeItem(idx)}
                          aria-label={t('common.delete', { defaultValue: 'Delete' })}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={firstId} className="text-xs">{cfg.first}</Label>
                      {cfg.firstMultiline ? (
                        <Textarea id={firstId} rows={2} value={item.first} onChange={(e) => updateItem(idx, 'first', e.target.value)} />
                      ) : (
                        <Input id={firstId} value={item.first} onChange={(e) => updateItem(idx, 'first', e.target.value)} />
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={secondId} className="text-xs">{cfg.second}</Label>
                      {cfg.secondMultiline ? (
                        <Textarea id={secondId} rows={3} value={item.second} onChange={(e) => updateItem(idx, 'second', e.target.value)} />
                      ) : (
                        <Input id={secondId} value={item.second} onChange={(e) => updateItem(idx, 'second', e.target.value)} />
                      )}
                    </div>
                  </div>
                  )
                })}
                <Button type="button" variant="outline" size="sm" onClick={addItem}>
                  <Plus className="mr-1 h-4 w-4" />
                  {cfg.addLabel}
                </Button>
              </div>
            )
          })()}
          {(blockType === 'hero' || blockType === 'cta' || blockType === 'booking' || blockType === 'text' || blockType === 'image' || blockType === 'gallery') && (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                {t('pages.blocks.fields.linkSection', { defaultValue: 'Link / CTA' })}
                {' '}
                <span className="text-muted-foreground/60">
                  ({t('common.optional', { defaultValue: 'optional' })})
                </span>
              </Label>
              <LinkPicker
                value={state.cta_url}
                label={state.cta_label}
                destinations={linkDestinations}
                commitOnChange
                onValueChange={(v) => update('cta_url', v)}
                onLabelChange={(v) => update('cta_label', v)}
              />
            </div>
          )}
        </div>

        <DialogFooter className="!mx-0 !mb-0 shrink-0 border-t">
          <Button variant="outline" onClick={handleClose}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button onClick={submit} disabled={saving || (!dirty && target.kind === 'edit')}>
            {saving
              ? t('common.saving', { defaultValue: 'Saving…' })
              : t('common.save', { defaultValue: 'Save' })}
          </Button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.discardChangesTitle', { defaultValue: 'Discard unsaved changes?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.discardChangesDescription', {
                defaultValue: 'You have unsaved changes. If you close now, they will be lost.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('pages.discardChangesKeep', { defaultValue: 'Keep editing' })}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setDiscardOpen(false); onClose() }}>
              {t('pages.discardChangesLeave', { defaultValue: 'Discard' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
