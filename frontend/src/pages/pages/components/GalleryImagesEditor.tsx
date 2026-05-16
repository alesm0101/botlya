import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, Link2, Plus, Star, Trash2, Upload, X } from 'lucide-react'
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

interface FileDraft {
  draftId: string
  kind: 'file'
  file: File | null
  previewUrl: string | null
  uploading: boolean
}

interface UrlDraft {
  draftId: string
  kind: 'url'
  url: string
  uploading: boolean
}

type DraftRow = FileDraft | UrlDraft

function translationFor(img: PageBlockGalleryImage, locale: string) {
  return img.translations.find((t) => t.locale === locale)
}

function previewSrcOf(img: PageBlockGalleryImage): string {
  return img.image || img.external_url || ''
}

function readApiError(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined
  const e = err as Record<string, unknown>
  const candidates = [e.non_field_errors, e.block, e.items, e.detail, e.image, e.locale, e.link_url]
  for (const c of candidates) {
    if (typeof c === 'string' && c) return c
  }
  return undefined
}

export function GalleryImagesEditor({
  pageId, blockId, locale, initial, onChange,
}: Props) {
  const { t } = useTranslation()
  // Bootstrap once from the initial prop and treat the local state as the
  // source of truth thereafter. The parent re-renders every keystroke
  // through onChange; using useEffect+initial as a reset would clobber the
  // local optimistic state on every blur. Resync only when the set of ids
  // changes (block switch).
  const [images, setImages] = useState<PageBlockGalleryImage[]>(initial)
  const lastIdsRef = useRef<string>(initial.map((i) => i.id).sort().join(','))
  useEffect(() => {
    const nextIds = initial.map((i) => i.id).sort().join(',')
    if (nextIds !== lastIdsRef.current) {
      lastIdsRef.current = nextIds
      setImages(initial)
    }
  }, [initial])

  const [drafts, setDrafts] = useState<DraftRow[]>([])
  // Keep a ref of the latest drafts so the unmount cleanup can revoke any
  // pending blob URLs without re-binding on every render.
  const draftsRef = useRef<DraftRow[]>(drafts)
  useEffect(() => { draftsRef.current = drafts }, [drafts])
  useEffect(() => () => {
    for (const d of draftsRef.current) {
      if (d.kind === 'file' && d.previewUrl) URL.revokeObjectURL(d.previewUrl)
    }
  }, [])

  const linkDestinations = useLinkDestinations()

  const sorted = useMemo(
    () => [...images].sort((a, b) => {
      if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1
      return a.order - b.order
    }),
    [images],
  )

  // Always update via functional setState so concurrent mutations don't
  // overwrite each other based on closed-over snapshots, and notify the
  // parent with the resolved next state.
  const applyImages = (
    updater: (prev: PageBlockGalleryImage[]) => PageBlockGalleryImage[],
  ) => {
    setImages((prev) => {
      const next = updater(prev)
      onChange(next)
      return next
    })
  }

  const addFileDraft = () => {
    setDrafts((prev) => [
      ...prev,
      { draftId: crypto.randomUUID(), kind: 'file', file: null, previewUrl: null, uploading: false },
    ])
  }

  const addUrlDraft = () => {
    setDrafts((prev) => [
      ...prev,
      { draftId: crypto.randomUUID(), kind: 'url', url: '', uploading: false },
    ])
  }

  const pickFile = (draftId: string, file: File | null) => {
    setDrafts((prev) => prev.map((d) => {
      if (d.draftId !== draftId || d.kind !== 'file') return d
      if (d.previewUrl) URL.revokeObjectURL(d.previewUrl)
      return {
        ...d, file,
        previewUrl: file ? URL.createObjectURL(file) : null,
      }
    }))
  }

  const setDraftUrl = (draftId: string, url: string) => {
    setDrafts((prev) => prev.map((d) => (
      d.draftId === draftId && d.kind === 'url' ? { ...d, url } : d
    )))
  }

  const removeDraft = (draftId: string) => {
    setDrafts((prev) => {
      const d = prev.find((x) => x.draftId === draftId)
      if (d?.kind === 'file' && d.previewUrl) URL.revokeObjectURL(d.previewUrl)
      return prev.filter((x) => x.draftId !== draftId)
    })
  }

  const uploadDraft = async (draftId: string) => {
    const draft = drafts.find((d) => d.draftId === draftId)
    if (!draft) return
    if (draft.kind === 'file' && !draft.file) return
    if (draft.kind === 'url' && !draft.url.trim()) return
    setDrafts((prev) => prev.map((d) => (
      d.draftId === draftId ? { ...d, uploading: true } : d
    )))
    try {
      const payload = draft.kind === 'file'
        ? { file: draft.file, order: images.length, is_cover: images.length === 0 }
        : { external_url: draft.url.trim(), order: images.length, is_cover: images.length === 0 }
      const created = await createGalleryImage(pageId, blockId, payload)
      applyImages((prev) => [...prev, created])
      removeDraft(draftId)
    } catch (err) {
      toast.error(readApiError(err) ?? t('pages.gallery.uploadError', { defaultValue: 'Could not upload image' }))
      setDrafts((prev) => prev.map((d) => (
        d.draftId === draftId ? { ...d, uploading: false } : d
      )))
    }
  }

  const updateTranslation = async (
    img: PageBlockGalleryImage, patch: TranslationPatch,
  ) => {
    // Snapshot pre-optimistic state so we can roll back on failure.
    let snapshot: PageBlockGalleryImage | undefined
    applyImages((prev) => prev.map((x) => {
      if (x.id !== img.id) return x
      snapshot = x
      const existing = x.translations.find((tr) => tr.locale === locale)
      const merged = existing
        ? { ...existing, ...patch }
        : {
            id: '',
            locale,
            alt: patch.alt ?? '',
            caption: patch.caption ?? '',
            link_url: patch.link_url ?? '',
            link_label: patch.link_label ?? '',
            created_at: '',
            updated_at: '',
          }
      return {
        ...x,
        translations: existing
          ? x.translations.map((tr) => tr.locale === locale ? merged : tr)
          : [...x.translations, merged],
      }
    }))
    try {
      const saved = await upsertGalleryImageTranslation(
        pageId, blockId, img.id, locale, patch,
      )
      applyImages((prev) => prev.map((x) => x.id === img.id ? {
        ...x,
        translations: x.translations.some((tr) => tr.locale === locale)
          ? x.translations.map((tr) => tr.locale === locale ? saved : tr)
          : [...x.translations, saved],
      } : x))
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not save' }))
      // Roll back to the snapshot taken before the optimistic write.
      if (snapshot) {
        const restore = snapshot
        applyImages((prev) => prev.map((x) => x.id === img.id ? restore : x))
      }
    }
  }

  const setCover = async (img: PageBlockGalleryImage) => {
    let snapshot: PageBlockGalleryImage[] | undefined
    applyImages((prev) => {
      snapshot = prev
      return prev.map((x) => ({ ...x, is_cover: x.id === img.id }))
    })
    try {
      const saved = await updateGalleryImage(pageId, blockId, img.id, { is_cover: true })
      applyImages((prev) => prev.map((x) => x.id === img.id ? saved : { ...x, is_cover: false }))
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not save' }))
      if (snapshot) {
        const restore = snapshot
        applyImages(() => restore)
      }
    }
  }

  const removeImage = async (img: PageBlockGalleryImage) => {
    let snapshot: PageBlockGalleryImage[] | undefined
    applyImages((prev) => {
      snapshot = prev
      return prev.filter((x) => x.id !== img.id)
    })
    try {
      await deleteGalleryImage(pageId, blockId, img.id)
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not delete' }))
      if (snapshot) {
        const restore = snapshot
        applyImages(() => restore)
      }
    }
  }

  const move = async (img: PageBlockGalleryImage, delta: -1 | 1) => {
    const idx = sorted.findIndex((x) => x.id === img.id)
    const target = idx + delta
    if (target < 0 || target >= sorted.length) return
    const reordered = [...sorted]
    ;[reordered[idx], reordered[target]] = [reordered[target], reordered[idx]]
    const items = reordered.map((x, i) => ({ id: x.id, order: i }))
    let snapshot: PageBlockGalleryImage[] | undefined
    applyImages((prev) => {
      snapshot = prev
      return reordered.map((x, i) => ({ ...x, order: i }))
    })
    try {
      const saved = await reorderGalleryImages(pageId, blockId, items)
      applyImages(() => saved)
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not reorder' }))
      if (snapshot) {
        const restore = snapshot
        applyImages(() => restore)
      }
    }
  }

  return (
    <div className="space-y-2">
      <Label>{t('pages.gallery.label', { defaultValue: 'Gallery images' })}</Label>
      <p className="text-xs text-muted-foreground">
        {t('pages.gallery.autosaveHint', { defaultValue: 'Changes save automatically.' })}
      </p>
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
                  loading="lazy"
                  decoding="async"
                  className="h-16 w-16 shrink-0 rounded border border-border object-cover"
                />
              )}
              <div className="flex-1 space-y-1">
                <Label className="text-xs">{t('pages.gallery.alt', { defaultValue: 'Alt text' })}</Label>
                <Input
                  value={tr?.alt ?? ''}
                  onChange={(e) => {
                    const v = e.target.value
                    applyImages((prev) => prev.map((x) => x.id === img.id ? {
                      ...x,
                      translations: x.translations.some((t2) => t2.locale === locale)
                        ? x.translations.map((t2) => t2.locale === locale ? { ...t2, alt: v } : t2)
                        : [...x.translations, { id: '', locale, alt: v, caption: '', link_url: '', link_label: '', created_at: '', updated_at: '' }],
                    } : x))
                  }}
                  onBlur={(e) => {
                    const original = tr?.alt ?? ''
                    if (original !== e.target.value) {
                      updateTranslation(img, { alt: e.target.value })
                    }
                  }}
                />
                <Label className="text-xs">{t('pages.gallery.caption', { defaultValue: 'Caption' })}</Label>
                <Textarea
                  rows={2}
                  value={tr?.caption ?? ''}
                  onChange={(e) => {
                    const v = e.target.value
                    applyImages((prev) => prev.map((x) => x.id === img.id ? {
                      ...x,
                      translations: x.translations.some((t2) => t2.locale === locale)
                        ? x.translations.map((t2) => t2.locale === locale ? { ...t2, caption: v } : t2)
                        : [...x.translations, { id: '', locale, alt: '', caption: v, link_url: '', link_label: '', created_at: '', updated_at: '' }],
                    } : x))
                  }}
                  onBlur={(e) => {
                    const original = tr?.caption ?? ''
                    if (original !== e.target.value) {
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

      {drafts.map((draft) => {
        const canSubmit = draft.kind === 'file' ? !!draft.file : draft.url.trim().length > 0
        return (
          <div key={draft.draftId} className="space-y-2 rounded-md border border-dashed border-border p-3">
            <div className="flex items-start gap-3">
              {draft.kind === 'file' && draft.previewUrl && (
                <img
                  src={draft.previewUrl}
                  alt=""
                  className="h-16 w-16 shrink-0 rounded border border-border object-cover"
                />
              )}
              <div className="flex-1 space-y-2">
                {draft.kind === 'file' ? (
                  <FilePickerButton
                    value={draft.file}
                    onValueChange={(file) => pickFile(draft.draftId, file)}
                    accept="image/*"
                    buttonLabel={t('pages.gallery.chooseImage', { defaultValue: 'Choose image' })}
                  />
                ) : (
                  <div className="space-y-1">
                    <Label className="text-xs">
                      {t('pages.gallery.externalUrlLabel', { defaultValue: 'Image URL' })}
                    </Label>
                    <Input
                      type="url"
                      placeholder="https://cdn.example.com/photo.jpg"
                      value={draft.url}
                      onChange={(e) => setDraftUrl(draft.draftId, e.target.value)}
                    />
                  </div>
                )}
                <div className="flex gap-2">
                  <Button
                    type="button" size="sm"
                    disabled={!canSubmit || draft.uploading}
                    onClick={() => uploadDraft(draft.draftId)}
                  >
                    <Upload className="mr-1 h-4 w-4" />
                    {draft.uploading
                      ? t('pages.gallery.uploading', { defaultValue: 'Uploading…' })
                      : draft.kind === 'file'
                        ? t('pages.gallery.upload', { defaultValue: 'Upload' })
                        : t('pages.gallery.addUrl', { defaultValue: 'Add' })}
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
        )
      })}

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={addFileDraft}>
          <Plus className="mr-1 h-4 w-4" />
          {t('pages.gallery.addImage', { defaultValue: 'Add image' })}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={addUrlDraft}>
          <Link2 className="mr-1 h-4 w-4" />
          {t('pages.gallery.addExternalUrl', { defaultValue: 'Add external URL' })}
        </Button>
      </div>
    </div>
  )
}
