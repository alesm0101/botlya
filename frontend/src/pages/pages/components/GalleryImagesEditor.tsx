import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, Plus, Star, Trash2, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { FilePickerButton } from '@/components/ui/file-picker-button'
import {
  createGalleryImage,
  deleteGalleryImage,
  reorderGalleryImages,
  updateGalleryImage,
  upsertGalleryImageTranslation,
  type PageBlockGalleryImage,
} from '@/lib/pages'
import { LinkPicker, useLinkDestinations } from '@/components/blocks'

type TranslationPatch = {
  alt?: string
  caption?: string
  link_url?: string
  link_label?: string
}

interface Props {
  pageId: string
  blockId: string
  locale: string
  initial: PageBlockGalleryImage[]
  onChange: (images: PageBlockGalleryImage[]) => void
}

interface DraftRow {
  draftId: string
  file: File | null
  previewUrl: string | null
  uploading: boolean
}

function makeDraftId() {
  return `draft-${Math.random().toString(36).slice(2)}`
}

function translationFor(img: PageBlockGalleryImage, locale: string) {
  return img.translations.find((t) => t.locale === locale)
}

function previewSrcOf(img: PageBlockGalleryImage): string {
  return img.image || img.external_url || ''
}

export function GalleryImagesEditor({
  pageId, blockId, locale, initial, onChange,
}: Props) {
  const { t } = useTranslation()
  const [images, setImages] = useState<PageBlockGalleryImage[]>(initial)
  const [drafts, setDrafts] = useState<DraftRow[]>([])
  const linkDestinations = useLinkDestinations()

  useEffect(() => { setImages(initial) }, [initial])

  const sorted = useMemo(
    () => [...images].sort((a, b) => {
      if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1
      return a.order - b.order
    }),
    [images],
  )

  const propagate = (next: PageBlockGalleryImage[]) => {
    setImages(next)
    onChange(next)
  }

  const addDraft = () => {
    setDrafts((prev) => [
      ...prev,
      { draftId: makeDraftId(), file: null, previewUrl: null, uploading: false },
    ])
  }

  const pickFile = (draftId: string, file: File | null) => {
    setDrafts((prev) => prev.map((d) => {
      if (d.draftId !== draftId) return d
      if (d.previewUrl) URL.revokeObjectURL(d.previewUrl)
      return {
        ...d, file,
        previewUrl: file ? URL.createObjectURL(file) : null,
      }
    }))
  }

  const removeDraft = (draftId: string) => {
    setDrafts((prev) => {
      const d = prev.find((x) => x.draftId === draftId)
      if (d?.previewUrl) URL.revokeObjectURL(d.previewUrl)
      return prev.filter((x) => x.draftId !== draftId)
    })
  }

  const uploadDraft = async (draftId: string) => {
    const draft = drafts.find((d) => d.draftId === draftId)
    if (!draft?.file) return
    setDrafts((prev) => prev.map((d) => (
      d.draftId === draftId ? { ...d, uploading: true } : d
    )))
    try {
      const created = await createGalleryImage(pageId, blockId, {
        file: draft.file,
        order: images.length,
        is_cover: images.length === 0,
      })
      propagate([...images, created])
      removeDraft(draftId)
    } catch {
      toast.error(t('pages.gallery.uploadError', { defaultValue: 'Could not upload image' }))
      setDrafts((prev) => prev.map((d) => (
        d.draftId === draftId ? { ...d, uploading: false } : d
      )))
    }
  }

  const updateTranslation = async (
    img: PageBlockGalleryImage, patch: TranslationPatch,
  ) => {
    const existing = translationFor(img, locale)
    const optimisticRow = {
      id: existing?.id ?? '',
      locale,
      alt: existing?.alt ?? '',
      caption: existing?.caption ?? '',
      link_url: existing?.link_url ?? '',
      link_label: existing?.link_label ?? '',
      created_at: existing?.created_at ?? '',
      updated_at: existing?.updated_at ?? '',
      ...patch,
    }
    propagate(images.map((x) => x.id === img.id ? {
      ...x,
      translations: existing
        ? x.translations.map((tr) => tr.locale === locale ? { ...tr, ...patch } : tr)
        : [...x.translations, optimisticRow],
    } : x))
    try {
      const saved = await upsertGalleryImageTranslation(
        pageId, blockId, img.id, locale, patch,
      )
      propagate(images.map((x) => x.id === img.id ? {
        ...x,
        translations: x.translations.some((tr) => tr.locale === locale)
          ? x.translations.map((tr) => tr.locale === locale ? saved : tr)
          : [...x.translations, saved],
      } : x))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  const setCover = async (img: PageBlockGalleryImage) => {
    const next = images.map((x) => ({ ...x, is_cover: x.id === img.id }))
    propagate(next)
    try {
      const saved = await updateGalleryImage(pageId, blockId, img.id, { is_cover: true })
      propagate(images.map((x) => x.id === img.id ? saved : { ...x, is_cover: false }))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
      propagate(images)
    }
  }

  const removeImage = async (img: PageBlockGalleryImage) => {
    const next = images.filter((x) => x.id !== img.id)
    propagate(next)
    try {
      await deleteGalleryImage(pageId, blockId, img.id)
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not delete' }))
      propagate(images)
    }
  }

  const move = async (img: PageBlockGalleryImage, delta: -1 | 1) => {
    const idx = sorted.findIndex((x) => x.id === img.id)
    const target = idx + delta
    if (target < 0 || target >= sorted.length) return
    const reordered = [...sorted]
    ;[reordered[idx], reordered[target]] = [reordered[target], reordered[idx]]
    const items = reordered.map((x, i) => ({ id: x.id, order: i }))
    const optimistic = reordered.map((x, i) => ({ ...x, order: i }))
    propagate(optimistic)
    try {
      const saved = await reorderGalleryImages(pageId, blockId, items)
      propagate(saved)
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not reorder' }))
      propagate(images)
    }
  }

  return (
    <div className="space-y-2">
      <Label>{t('pages.gallery.label', { defaultValue: 'Gallery images' })}</Label>
      {sorted.length === 0 && drafts.length === 0 && (
        <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {t('pages.gallery.emptyState', {
            defaultValue: 'No images yet. Click below to add one.',
          })}
        </p>
      )}

      {sorted.map((img, idx) => {
        const tr = translationFor(img, locale)
        const src = previewSrcOf(img)
        return (
          <div key={img.id} className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
            <div className="flex items-start gap-3">
              {src && (
                <img
                  src={src}
                  alt=""
                  className="h-16 w-16 shrink-0 rounded border border-border object-cover"
                />
              )}
              <div className="flex-1 space-y-1">
                <Label className="text-xs">{t('pages.gallery.alt', { defaultValue: 'Alt text' })}</Label>
                <Input
                  defaultValue={tr?.alt ?? ''}
                  onBlur={(e) => {
                    if ((tr?.alt ?? '') !== e.target.value) {
                      updateTranslation(img, { alt: e.target.value })
                    }
                  }}
                />
                <Label className="text-xs">{t('pages.gallery.caption', { defaultValue: 'Caption' })}</Label>
                <Textarea
                  rows={2}
                  defaultValue={tr?.caption ?? ''}
                  onBlur={(e) => {
                    if ((tr?.caption ?? '') !== e.target.value) {
                      updateTranslation(img, { caption: e.target.value })
                    }
                  }}
                />
              </div>
              <div className="flex flex-col items-center gap-1">
                <Button
                  type="button" variant="ghost" size="icon-sm"
                  onClick={() => setCover(img)}
                  aria-label={t('pages.gallery.setCover', { defaultValue: 'Set as cover' })}
                  title={t('pages.gallery.setCover', { defaultValue: 'Set as cover' })}
                >
                  <Star className={`h-4 w-4 ${img.is_cover ? 'fill-amber-400 text-amber-400' : ''}`} />
                </Button>
                <Button
                  type="button" variant="ghost" size="icon-sm"
                  disabled={idx === 0}
                  onClick={() => move(img, -1)}
                  aria-label={t('common.moveUp', { defaultValue: 'Move up' })}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  type="button" variant="ghost" size="icon-sm"
                  disabled={idx === sorted.length - 1}
                  onClick={() => move(img, 1)}
                  aria-label={t('common.moveDown', { defaultValue: 'Move down' })}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  type="button" variant="ghost" size="icon-sm"
                  onClick={() => removeImage(img)}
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
                    updateTranslation(img, { link_url: v })
                  }
                }}
                onLabelChange={(v) => {
                  if ((tr?.link_label ?? '') !== v) {
                    updateTranslation(img, { link_label: v })
                  }
                }}
              />
            </div>
          </div>
        )
      })}

      {drafts.map((draft) => (
        <div key={draft.draftId} className="space-y-2 rounded-md border border-dashed border-border p-3">
          <div className="flex items-start gap-3">
            {draft.previewUrl && (
              <img
                src={draft.previewUrl}
                alt=""
                className="h-16 w-16 shrink-0 rounded border border-border object-cover"
              />
            )}
            <div className="flex-1 space-y-2">
              <FilePickerButton
                value={draft.file}
                onValueChange={(file) => pickFile(draft.draftId, file)}
                accept="image/*"
                buttonLabel={t('pages.gallery.chooseImage', { defaultValue: 'Choose image' })}
              />
              <div className="flex gap-2">
                <Button
                  type="button" size="sm"
                  disabled={!draft.file || draft.uploading}
                  onClick={() => uploadDraft(draft.draftId)}
                >
                  <Upload className="mr-1 h-4 w-4" />
                  {draft.uploading
                    ? t('pages.gallery.uploading', { defaultValue: 'Uploading…' })
                    : t('pages.gallery.upload', { defaultValue: 'Upload' })}
                </Button>
                <Button
                  type="button" variant="ghost" size="sm"
                  onClick={() => removeDraft(draft.draftId)}
                >
                  <X className="mr-1 h-4 w-4" />
                  {t('common.cancel', { defaultValue: 'Cancel' })}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ))}

      <Button type="button" variant="outline" size="sm" onClick={addDraft}>
        <Plus className="mr-1 h-4 w-4" />
        {t('pages.gallery.addImage', { defaultValue: 'Add image' })}
      </Button>
    </div>
  )
}
