import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  createBlock, updateBlock, createBlockTranslation, updateBlockTranslation,
  type BlockType, type PageBlock, type PageBlockTranslation,
} from '@/lib/pages'
import { LinkPicker, useLinkDestinations } from '@/components/blocks'

export type BlockEditTarget =
  | { kind: 'edit'; block: PageBlock }
  | { kind: 'new'; type: BlockType }

interface Props {
  target: BlockEditTarget
  pageId: string
  locale: string
  onClose: () => void
  onBlockSaved: (block: PageBlock) => void
  onTranslationSaved: (blockId: string, translation: PageBlockTranslation) => void
}

interface ContentState {
  title: string
  body: string
  caption: string
  alt: string
  cta_label: string
  cta_url: string
  items_text: string
  images_text: string
}

const emptyState: ContentState = {
  title: '', body: '', caption: '', alt: '',
  cta_label: '', cta_url: '',
  items_text: '', images_text: '',
}

function stateFromContent(content: Record<string, unknown>): ContentState {
  const str = (key: string) => typeof content[key] === 'string' ? (content[key] as string) : ''
  const itemsArr = Array.isArray(content.items) ? content.items as Array<Record<string, unknown>> : []
  const imagesArr = Array.isArray(content.images) ? content.images as Array<string | Record<string, unknown>> : []
  return {
    title: str('title'),
    body: str('body'),
    caption: str('caption'),
    alt: str('alt'),
    cta_label: str('cta_label') || str('link_label'),
    cta_url: str('cta_url') || str('link_url') || str('booking_url'),
    items_text: itemsArr
      .map((i) => {
        const q = typeof i.question === 'string' ? i.question : typeof i.title === 'string' ? i.title : ''
        const a = typeof i.answer === 'string' ? i.answer : typeof i.description === 'string' ? i.description : ''
        return `${q}\n${a}`.trim()
      })
      .join('\n\n'),
    images_text: imagesArr
      .map((img) => typeof img === 'string' ? img : (typeof (img as Record<string, unknown>).url === 'string' ? (img as Record<string, string>).url : ''))
      .filter(Boolean)
      .join('\n'),
  }
}

function contentFromState(type: BlockType, s: ContentState): Record<string, unknown> {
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
    case 'gallery':
      return {
        images: s.images_text.split('\n').map((x) => x.trim()).filter(Boolean),
        ...cta,
      }
    case 'faq':
    case 'highlights':
    case 'testimonials': {
      const items = s.items_text
        .split(/\n\n+/)
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
          const [first, ...rest] = chunk.split('\n')
          return type === 'faq'
            ? { question: first.trim(), answer: rest.join('\n').trim() }
            : type === 'testimonials'
              ? { text: first.trim(), author: rest.join('\n').trim() }
              : { title: first.trim(), description: rest.join('\n').trim() }
        })
      return { items, ...cta }
    }
    default:
      return { ...cta }
  }
}

export function BlockEditDialog({
  target, pageId, locale, onClose, onBlockSaved, onTranslationSaved,
}: Props) {
  const { t } = useTranslation()
  const blockType = target.kind === 'edit' ? target.block.block_type : target.type
  const existingTranslation = target.kind === 'edit'
    ? target.block.translations.find((tr) => tr.locale === locale)
    : undefined
  const initial = useMemo<ContentState>(() => {
    if (target.kind === 'edit' && existingTranslation) {
      return stateFromContent(existingTranslation.content)
    }
    return { ...emptyState }
  }, [target, existingTranslation])

  const [state, setState] = useState<ContentState>(initial)
  const [saving, setSaving] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const linkDestinations = useLinkDestinations()

  useEffect(() => { setState(initial) }, [initial])

  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const handleClose = () => {
    if (dirty) setDiscardOpen(true)
    else onClose()
  }

  const submit = async () => {
    setSaving(true)
    try {
      const content = contentFromState(blockType, state)
      if (target.kind === 'new') {
        const created = await createBlock(pageId, { block_type: blockType, order: 9999 })
        onBlockSaved(created)
        const tr = await createBlockTranslation(pageId, created.id, { locale, content })
        onTranslationSaved(created.id, tr)
        toast.success(t('pages.blocks.created', { defaultValue: 'Block created' }))
      } else {
        const block = target.block
        if (existingTranslation) {
          const tr = await updateBlockTranslation(pageId, block.id, locale, { content })
          onTranslationSaved(block.id, tr)
        } else {
          const tr = await createBlockTranslation(pageId, block.id, { locale, content })
          onTranslationSaved(block.id, tr)
        }
        toast.success(t('common.saved', { defaultValue: 'Saved' }))
      }
      onClose()
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSaving(false)
    }
  }

  const update = <K extends keyof ContentState>(key: K, value: ContentState[K]) =>
    setState((prev) => ({ ...prev, [key]: value }))

  return (
    <Dialog open onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {target.kind === 'new'
              ? t('pages.blocks.newTitle', { type: blockType, defaultValue: 'New {{type}} block' })
              : t('pages.blocks.editTitle', { type: blockType, defaultValue: 'Edit {{type}} block' })}
            {' — '}{locale.toUpperCase()}
          </DialogTitle>
          <DialogDescription>
            {t('pages.blocks.editDescription', {
              defaultValue: 'Edit the content for this locale. Block type and order are shared across languages.',
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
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
          {blockType === 'gallery' && (
            <div className="space-y-1.5">
              <Label>{t('pages.blocks.fields.imagesUrls', { defaultValue: 'Image URLs (one per line)' })}</Label>
              <Textarea rows={5} value={state.images_text} onChange={(e) => update('images_text', e.target.value)} />
            </div>
          )}
          {(blockType === 'faq' || blockType === 'highlights' || blockType === 'testimonials') && (
            <div className="space-y-1.5">
              <Label>
                {t('pages.blocks.fields.items', {
                  defaultValue: 'Items (one per paragraph; first line = header, rest = body)',
                })}
              </Label>
              <Textarea
                rows={8}
                placeholder="¿Pregunta?\nRespuesta.\n\nOtra pregunta?\nOtra respuesta."
                value={state.items_text}
                onChange={(e) => update('items_text', e.target.value)}
              />
            </div>
          )}
          {(blockType === 'hero' || blockType === 'cta' || blockType === 'booking' || blockType === 'text' || blockType === 'image' || blockType === 'gallery') && (
            <div className="space-y-1.5">
              <Label>
                {t('pages.blocks.fields.ctaLabel', { defaultValue: 'CTA label' })}
              </Label>
              <Input value={state.cta_label} onChange={(e) => update('cta_label', e.target.value)} />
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

        <DialogFooter>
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

// Silence unused imports during progressive adoption.
void updateBlock
