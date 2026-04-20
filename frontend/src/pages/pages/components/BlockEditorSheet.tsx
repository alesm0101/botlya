import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { BlockType, BlockWritable, PageBlock } from '@/lib/pages'
import { LinkPicker, useLinkDestinations } from '@/components/blocks'

interface Props {
  open: boolean
  block: PageBlock | null
  blockType: BlockType | null
  saving: boolean
  onClose: () => void
  onSave: (data: BlockWritable, image: File | null) => void
}

interface FormState {
  // text
  text_body: string
  // image
  image_alt: string
  image_caption: string
  // hero
  hero_title: string
  hero_body: string
  // gallery
  gallery_images: string
  // shared link (all block types)
  link_url: string
  link_label: string
}

const emptyState: FormState = {
  text_body: '',
  image_alt: '',
  image_caption: '',
  hero_title: '',
  hero_body: '',
  gallery_images: '',
  link_url: '',
  link_label: '',
}

function blockToState(block: PageBlock | null): FormState {
  if (!block) return { ...emptyState }
  const c = block.content as Record<string, unknown>
  const str = (key: string) => (typeof c[key] === 'string' ? (c[key] as string) : '')
  const galleryArr = Array.isArray(c.images) ? (c.images as string[]) : []

  // Backwards compat: hero used to have cta_url/cta_label, now uses link_url/link_label
  const linkUrl = str('link_url') || str('cta_url')
  const linkLabel = str('link_label') || str('cta_label')

  return {
    text_body: str('body'),
    image_alt: str('alt'),
    image_caption: str('caption'),
    hero_title: str('title'),
    hero_body: str('body'),
    gallery_images: galleryArr.join('\n'),
    link_url: linkUrl,
    link_label: linkLabel,
  }
}

function buildContent(type: BlockType, state: FormState): Record<string, unknown> {
  const linkFields =
    state.link_url || state.link_label
      ? { link_url: state.link_url, link_label: state.link_label }
      : {}

  switch (type) {
    case 'text':
      return { body: state.text_body, ...linkFields }
    case 'image':
      return { alt: state.image_alt, caption: state.image_caption, ...linkFields }
    case 'hero':
      return {
        title: state.hero_title,
        body: state.hero_body,
        ...linkFields,
      }
    case 'gallery':
      return {
        images: state.gallery_images
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        ...linkFields,
      }
    default:
      return { ...linkFields }
  }
}

export function BlockEditorSheet({ open, block, blockType, saving, onClose, onSave }: Props) {
  const { t } = useTranslation()
  const linkDestinations = useLinkDestinations()
  const [state, setState] = useState<FormState>(() => blockToState(block))
  const [image, setImage] = useState<File | null>(null)
  const [initialState, setInitialState] = useState<FormState>(() => blockToState(block))
  const [prevKey, setPrevKey] = useState<string>(`${open}-${block?.id ?? 'new'}`)
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  const type = blockType ?? block?.block_type ?? null

  const currentKey = `${open}-${block?.id ?? 'new'}`
  if (currentKey !== prevKey) {
    setPrevKey(currentKey)
    if (open) {
      const fresh = blockToState(block)
      setState(fresh)
      setInitialState(fresh)
      setImage(null)
      setConfirmDiscard(false)
    }
  }

  if (!type) return null

  const isDirty =
    image !== null ||
    JSON.stringify(state) !== JSON.stringify(initialState)

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setState((prev) => ({ ...prev, [key]: value }))

  const handleSave = () => {
    onSave(
      {
        block_type: type,
        content: buildContent(type, state),
        order: block?.order ?? 0,
      },
      image,
    )
  }

  const handleRequestClose = () => {
    if (isDirty) {
      setConfirmDiscard(true)
    } else {
      onClose()
    }
  }

  const handleConfirmDiscard = () => {
    setConfirmDiscard(false)
    onClose()
  }

  return (
    <>
    <Dialog open={open} onOpenChange={(v) => !v && handleRequestClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden sm:max-w-lg">
        <DialogHeader className="shrink-0 px-4 pt-4">
          <DialogTitle>
            {block
              ? t('pages.blocks.editTitle', { type: t(`pages.blocks.types.${type}`) })
              : t('pages.blocks.newTitle', { type: t(`pages.blocks.types.${type}`) })}
          </DialogTitle>
          <DialogDescription>{t('pages.blocks.editDescription')}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
          {/* Type-specific fields */}
          {type === 'text' && (
            <div className="grid gap-2">
              <Label htmlFor="text-body">{t('pages.blocks.fields.body')}</Label>
              <Textarea
                id="text-body"
                rows={10}
                value={state.text_body}
                onChange={(e) => set('text_body', e.target.value)}
              />
            </div>
          )}

          {type === 'image' && (
            <>
              <div className="grid gap-2">
                <Label htmlFor="image-file">{t('pages.blocks.fields.image')}</Label>
                <Input
                  id="image-file"
                  type="file"
                  accept="image/*"
                  onChange={(e) => setImage(e.target.files?.[0] ?? null)}
                />
                {block?.image && !image && (
                  <p className="text-xs text-muted-foreground">
                    {t('pages.blocks.fields.currentImage')}:{' '}
                    <span className="font-mono">{block.image}</span>
                  </p>
                )}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="image-alt">{t('pages.blocks.fields.alt')}</Label>
                <Input
                  id="image-alt"
                  value={state.image_alt}
                  onChange={(e) => set('image_alt', e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="image-caption">{t('pages.blocks.fields.caption')}</Label>
                <Input
                  id="image-caption"
                  value={state.image_caption}
                  onChange={(e) => set('image_caption', e.target.value)}
                />
              </div>
            </>
          )}

          {type === 'hero' && (
            <>
              <div className="grid gap-2">
                <Label htmlFor="hero-title">{t('pages.blocks.fields.title')}</Label>
                <Input
                  id="hero-title"
                  value={state.hero_title}
                  onChange={(e) => set('hero_title', e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="hero-body">{t('pages.blocks.fields.body')}</Label>
                <Textarea
                  id="hero-body"
                  rows={4}
                  value={state.hero_body}
                  onChange={(e) => set('hero_body', e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="hero-image">{t('pages.blocks.fields.image')}</Label>
                <Input
                  id="hero-image"
                  type="file"
                  accept="image/*"
                  onChange={(e) => setImage(e.target.files?.[0] ?? null)}
                />
                {block?.image && !image && (
                  <p className="text-xs text-muted-foreground">
                    {t('pages.blocks.fields.currentImage')}:{' '}
                    <span className="font-mono">{block.image}</span>
                  </p>
                )}
              </div>
            </>
          )}

          {type === 'gallery' && (
            <div className="grid gap-2">
              <Label htmlFor="gallery-images">{t('pages.blocks.fields.galleryImages')}</Label>
              <Textarea
                id="gallery-images"
                rows={8}
                placeholder={t('pages.blocks.fields.galleryHint')}
                value={state.gallery_images}
                onChange={(e) => set('gallery_images', e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t('pages.blocks.fields.galleryHint')}</p>
            </div>
          )}

          {/* Link / CTA section — available for all block types */}
          <div className="grid gap-2">
            <Label className="text-sm font-medium text-foreground">
              {t('pages.blocks.fields.linkSection')}
            </Label>
            <LinkPicker
              value={state.link_url}
              label={state.link_label}
              destinations={linkDestinations}
              onValueChange={(v) => set('link_url', v)}
              onLabelChange={(v) => set('link_label', v)}
            />
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t border-border px-4 pb-4 pt-3">
          <Button variant="outline" onClick={handleRequestClose} disabled={saving}>
            {t('pages.editor.cancel')}
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? t('pages.editor.saving') : t('pages.editor.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('pages.blocks.confirmDiscardTitle')}</DialogTitle>
          <DialogDescription>{t('pages.blocks.confirmDiscardDescription')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setConfirmDiscard(false)}>
            {t('pages.blocks.confirmDiscardKeep')}
          </Button>
          <Button variant="destructive" onClick={handleConfirmDiscard}>
            {t('pages.blocks.confirmDiscardLeave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  )
}
