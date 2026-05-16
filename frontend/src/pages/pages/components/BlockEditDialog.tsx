import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { FilePickerButton } from '@/components/ui/file-picker-button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  clearBlockImage,
  createBlock, updateBlock, createBlockTranslation, updateBlockTranslation,
  type BlockType, type PageBlock, type PageBlockGalleryImage,
} from '@/lib/pages'
import { LinkPicker, useLinkDestinations } from '@/components/blocks'
import { GalleryImagesEditor } from './GalleryImagesEditor'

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

interface ContentItem { first: string; second: string }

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
  const str = (key: string) => typeof content[key] === 'string' ? (content[key] as string) : ''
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
      const items = s.items
        .filter((i) => i.first.trim() || i.second.trim())
        .map((i) => ({
          [keys.first]: i.first.trim(),
          [keys.second]: i.second.trim(),
        }))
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
  // Depend on stable primitives, not on the `target` object identity, so
  // an unrelated parent re-render doesn't recompute initial and reset state.
  const targetIdentity = target.kind === 'edit' ? target.block.id : `new:${target.type}`
  const translationContent = existingTranslation?.content
  const initial = useMemo<ContentState>(() => {
    if (target.kind === 'edit' && existingTranslation) {
      return stateFromContent(blockType, existingTranslation.content)
    }
    return { ...emptyState }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetIdentity, locale])

  const [state, setState] = useState<ContentState>(initial)
  const [saving, setSaving] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const linkDestinations = useLinkDestinations()

  useEffect(() => { setState(initial); setImageFile(null) }, [initial])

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

  const dirty = JSON.stringify(state) !== JSON.stringify(initial) || imageFile !== null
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
        const created = await createBlock(
          pageId, { block_type: blockType, order: 9999 }, imageFile,
        )
        const tr = await createBlockTranslation(pageId, created.id, { locale, content })
        onSaved({ ...created, translations: [...(created.translations ?? []), tr] })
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
        onSaved({ ...updatedBlock, translations: nextTranslations })
        toast.success(t('common.saved', { defaultValue: 'Saved' }))
      }
      onClose()
    } catch (err) {
      // Surface DRF validation messages instead of swallowing them.
      const apiMsg = (() => {
        if (!err || typeof err !== 'object') return undefined
        const e = err as Record<string, unknown>
        for (const k of ['non_field_errors', 'detail', 'image', 'block_type', 'content']) {
          const v = e[k]
          if (typeof v === 'string' && v) return v
        }
        return undefined
      })()
      toast.error(apiMsg ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSaving(false)
    }
  }

  const update = <K extends keyof ContentState>(key: K, value: ContentState[K]) =>
    setState((prev) => ({ ...prev, [key]: value }))

  return (
    <Dialog open onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="sm:max-w-lg flex flex-col max-h-[90vh] gap-0 p-0">
        <DialogHeader className="shrink-0 p-4 pb-3 border-b">
          <DialogTitle>
            {target.kind === 'new'
              ? t('pages.blocks.newTitle', { type: blockType, defaultValue: 'New {{type}} block' })
              : t('pages.blocks.editTitle', { type: blockType, defaultValue: 'Edit {{type}} block' })}
            {' — '}{locale.toUpperCase()}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-4 space-y-3">
          {(() => {
            const blockImage = target.kind === 'edit' ? target.block.image : ''
            const previewSrc = imagePreviewUrl ?? blockImage
            const hasPreview = Boolean(previewSrc)
            return (
              <>
                <DialogDescription className="text-muted-foreground text-sm">
                  {supportsImage
                    ? t('pages.blocks.editDescriptionWithImage', {
                        defaultValue:
                          'Edit the content for this locale. Block type, order and the image are shared across languages.',
                      })
                    : t('pages.blocks.editDescription', {
                        defaultValue:
                          'Edit the content for this locale. Block type and order are shared across languages.',
                      })}
                </DialogDescription>
                {supportsImage && (
                  <div className="space-y-1.5">
                    <Label>{t('pages.blocks.fields.image', { defaultValue: 'Image' })}</Label>
                    {hasPreview && (
                      <div className="overflow-hidden rounded-md border border-border bg-muted">
                        <img
                          src={previewSrc}
                          alt=""
                          className="block max-h-48 w-full object-contain"
                        />
                      </div>
                    )}
                    <FilePickerButton
                      value={imageFile}
                      onValueChange={setImageFile}
                      accept="image/*"
                      buttonLabel={blockImage
                        ? t('pages.blocks.imageReplace', { defaultValue: 'Replace image' })
                        : t('pages.blocks.imageChoose', { defaultValue: 'Choose image' })}
                    />
                    {target.kind === 'edit' && blockImage && !imageFile && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={async () => {
                          try {
                            const updated = await clearBlockImage(pageId, target.block.id)
                            onSaved(updated)
                            toast.success(t('pages.blocks.imageDeleted', { defaultValue: 'Image deleted' }))
                          } catch {
                            toast.error(t('common.saveError', { defaultValue: 'Could not delete' }))
                          }
                        }}
                      >
                        <Trash2 className="mr-1 h-4 w-4" />
                        {t('pages.blocks.imageDelete', { defaultValue: 'Delete image' })}
                      </Button>
                    )}
                    {imageFile && (
                      <p className="text-xs text-muted-foreground">
                        {t('pages.blocks.imagePending', {
                          name: imageFile.name,
                          defaultValue: 'New image: {{name}} (will be uploaded on save)',
                        })}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {t('pages.blocks.imageSharedHint', {
                        defaultValue: 'Shared across all languages. Manage from the block actions menu.',
                      })}
                    </p>
                  </div>
                )}
              </>
            )
          })()}
          {(blockType === 'hero' || blockType === 'cta' || blockType === 'booking') && (
            <div className="space-y-1.5">
              <Label>{t('pages.fields.title', { defaultValue: 'Title' })}</Label>
              <Input value={state.title} onChange={(e) => update('title', e.target.value)} />
            </div>
          )}
          {(blockType === 'text' || blockType === 'hero' || blockType === 'cta' || blockType === 'booking') && (
            <div className="space-y-1.5">
              <Label>
                {t('pages.blocks.fields.body', { defaultValue: 'Body' })}
              </Label>
              <Textarea rows={5} value={state.body} onChange={(e) => update('body', e.target.value)} />
            </div>
          )}
          {blockType === 'image' && (
            <>
              <div className="space-y-1.5">
                <Label>{t('pages.blocks.fields.alt', { defaultValue: 'Alt text' })}</Label>
                <Input value={state.alt} onChange={(e) => update('alt', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>{t('pages.blocks.fields.caption', { defaultValue: 'Caption' })}</Label>
                <Input value={state.caption} onChange={(e) => update('caption', e.target.value)} />
              </div>
            </>
          )}
          {blockType === 'gallery' && target.kind === 'edit' && (
            <GalleryImagesEditor
              pageId={pageId}
              blockId={target.block.id}
              locale={locale}
              initial={target.block.gallery_images ?? []}
              onChange={(next: PageBlockGalleryImage[]) => {
                onSaved({ ...target.block, gallery_images: next })
              }}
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
              const target = idx + delta
              if (target < 0 || target >= next.length) return
              ;[next[idx], next[target]] = [next[target], next[idx]]
              update('items', next)
            }
            const updateItem = (idx: number, key: 'first' | 'second', value: string) => {
              const next = state.items.map((it, i) => i === idx ? { ...it, [key]: value } : it)
              update('items', next)
            }
            const removeItem = (idx: number) =>
              update('items', state.items.filter((_, i) => i !== idx))
            const addItem = () =>
              update('items', [...state.items, { first: '', second: '' }])
            return (
              <div className="space-y-3">
                {state.items.length === 0 && (
                  <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                    {t('pages.blocks.itemsEmpty', {
                      defaultValue: 'No items yet. Click below to add one.',
                    })}
                  </p>
                )}
                {state.items.map((item, idx) => (
                  <div key={idx} className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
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
                      <Label className="text-xs">{cfg.first}</Label>
                      {cfg.firstMultiline ? (
                        <Textarea rows={2} value={item.first} onChange={(e) => updateItem(idx, 'first', e.target.value)} />
                      ) : (
                        <Input value={item.first} onChange={(e) => updateItem(idx, 'first', e.target.value)} />
                      )}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{cfg.second}</Label>
                      {cfg.secondMultiline ? (
                        <Textarea rows={3} value={item.second} onChange={(e) => updateItem(idx, 'second', e.target.value)} />
                      ) : (
                        <Input value={item.second} onChange={(e) => updateItem(idx, 'second', e.target.value)} />
                      )}
                    </div>
                  </div>
                ))}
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

