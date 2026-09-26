import { type ChangeEvent, memo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, Star, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { LinkPicker, type LinkDestination } from '@/components/blocks'
import { useDraftField } from '@/hooks/useDraftField'
import type { PageBlockGalleryImage } from '@/lib/pages'

type TranslationPatch = {
  alt?: string
  caption?: string
  link_url?: string
  link_label?: string
}

interface Props {
  img: PageBlockGalleryImage
  locale: string
  isFirst: boolean
  isLast: boolean
  linkDestinations: LinkDestination[]
  onTranslationPatch: (img: PageBlockGalleryImage, patch: TranslationPatch) => void
  onSetCover: (img: PageBlockGalleryImage) => void
  onMove: (img: PageBlockGalleryImage, delta: -1 | 1) => void
  onRemove: (img: PageBlockGalleryImage) => void
  onReplaceFile: (img: PageBlockGalleryImage, file: File) => Promise<void> | void
}

function translationFor(img: PageBlockGalleryImage, locale: string) {
  return img.translations.find((t) => t.locale === locale)
}

function previewSrcOf(img: PageBlockGalleryImage): string {
  return img.image || img.external_url || ''
}

/**
 * One row of the gallery editor. Holds local draft state (via `useDraftField`)
 * for the alt and caption inputs so each keystroke doesn't re-render the
 * whole list — and so an optimistic-rollback that re-emits the upstream
 * value doesn't clobber the in-flight typing. Commits propagate on blur.
 */
function GalleryImageRowImpl({
  img, locale, isFirst, isLast, linkDestinations,
  onTranslationPatch, onSetCover, onMove, onRemove, onReplaceFile,
}: Props) {
  const { t } = useTranslation()
  const tr = translationFor(img, locale)
  const src = previewSrcOf(img)

  const altField = useDraftField(
    tr?.alt ?? '',
    (next) => onTranslationPatch(img, { alt: next }),
  )
  const captionField = useDraftField(
    tr?.caption ?? '',
    (next) => onTranslationPatch(img, { caption: next }),
  )

  const replaceInputRef = useRef<HTMLInputElement>(null)
  const [replacing, setReplacing] = useState(false)

  const handleReplaceClick = () => {
    if (replacing || !replaceInputRef.current) return
    // Reset before opening so picking the same file twice still fires `change`.
    replaceInputRef.current.value = ''
    replaceInputRef.current.click()
  }

  const handleReplacePick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setReplacing(true)
    try {
      await onReplaceFile(img, file)
    } finally {
      setReplacing(false)
    }
  }

  return (
    <div className="cmp-gallery-image-row space-y-2 rounded-md border border-border bg-muted/30 p-3">
      <div className="flex items-start gap-3">
        {src && (
          <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-16 w-16 shrink-0 rounded border border-border object-cover"
          />
        )}
        <div className="flex-1 space-y-1">
          <Label className="text-xs">{t('pages.gallery.alt', { defaultValue: 'Alt text' })}</Label>
          <Input {...altField} />
          <Label className="text-xs">{t('pages.gallery.caption', { defaultValue: 'Caption' })}</Label>
          <Textarea rows={2} {...captionField} />
        </div>
        <div className="flex flex-col items-center gap-1">
          <Button
            type="button" variant="ghost" size="icon-sm"
            onClick={handleReplaceClick}
            disabled={replacing}
            aria-label={t('pages.gallery.replaceImage', { defaultValue: 'Replace image' })}
            title={t('pages.gallery.replaceImage', { defaultValue: 'Replace image' })}
          >
            <Upload className="h-4 w-4" />
          </Button>
          <input
            ref={replaceInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleReplacePick}
          />
          <Button
            type="button" variant="ghost" size="icon-sm"
            onClick={() => onSetCover(img)}
            aria-label={t('pages.gallery.setCover', { defaultValue: 'Set as cover' })}
            title={t('pages.gallery.setCover', { defaultValue: 'Set as cover' })}
          >
            <Star className={`h-4 w-4 ${img.is_cover ? 'fill-amber-400 text-amber-400' : ''}`} />
          </Button>
          <Button
            type="button" variant="ghost" size="icon-sm"
            disabled={isFirst}
            onClick={() => onMove(img, -1)}
            aria-label={t('common.moveUp', { defaultValue: 'Move up' })}
          >
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            type="button" variant="ghost" size="icon-sm"
            disabled={isLast}
            onClick={() => onMove(img, 1)}
            aria-label={t('common.moveDown', { defaultValue: 'Move down' })}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button
            type="button" variant="ghost" size="icon-sm"
            onClick={() => onRemove(img)}
            aria-label={t('common.delete', { defaultValue: 'Delete' })}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">
          {t('pages.gallery.imageLink', { defaultValue: 'Link / CTA' })}
          {' '}
          <span className="text-muted-foreground/60">
            ({t('common.optional', { defaultValue: 'optional' })})
          </span>
        </Label>
        <LinkPicker
          value={tr?.link_url ?? ''}
          label={tr?.link_label ?? ''}
          destinations={linkDestinations}
          onValueChange={(v) => {
            if ((tr?.link_url ?? '') !== v) {
              onTranslationPatch(img, { link_url: v })
            }
          }}
          onLabelChange={(v) => {
            if ((tr?.link_label ?? '') !== v) {
              onTranslationPatch(img, { link_label: v })
            }
          }}
        />
      </div>
    </div>
  )
}

export const GalleryImageRow = memo(GalleryImageRowImpl)
