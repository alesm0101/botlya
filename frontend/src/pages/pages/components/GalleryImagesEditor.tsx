import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Link2, Plus, Upload, X } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { FilePickerButton } from '@/components/ui/custom/file-picker-button'
import {
  createGalleryImage,
  deleteGalleryImage,
  reorderGalleryImages,
  updateGalleryImage,
  upsertGalleryImageTranslation,
  type PageBlockGalleryImage,
} from '@/lib/pages'
import { readApiError } from '@/lib/api'
import { useLinkDestinations } from '@/components/blocks'
import { GalleryImageRow } from './GalleryImageRow'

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
  // Controlled: parent owns the images. `setImages` mirrors useState's
  // functional API so optimistic + rollback chains read the latest snapshot.
  images: PageBlockGalleryImage[]
  setImages: (updater: (prev: PageBlockGalleryImage[]) => PageBlockGalleryImage[]) => void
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

export function GalleryImagesEditor({
  pageId, blockId, locale, images, setImages,
}: Props) {
  const { t } = useTranslation()

  const [drafts, setDrafts] = useState<DraftRow[]>([])
  // Hard delete (no trash for binary assets) — always confirm first.
  const [pendingRemove, setPendingRemove] = useState<PageBlockGalleryImage | null>(null)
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
    () => images.toSorted((a, b) => {
      if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1
      return a.order - b.order
    }),
    [images],
  )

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
    if (!draft || draft.uploading) return
    // Synchronously mark this draft as in-flight via the functional setter
    // so a double-click can't reach `createGalleryImage` twice — React
    // batches the disabled-button render but a rapid second click fires
    // before the DOM updates. The `draft.uploading` check above guards
    // against the closure-stale case but the functional update is the
    // real lock.
    let raced = false
    setDrafts((prev) => prev.map((d) => {
      if (d.draftId !== draftId) return d
      if (d.uploading) { raced = true; return d }
      return { ...d, uploading: true }
    }))
    if (raced) return
    try {
      const isCover = images.length === 0
      const order = images.length
      let created: PageBlockGalleryImage
      if (draft.kind === 'file') {
        if (!draft.file) return
        created = await createGalleryImage(pageId, blockId, {
          kind: 'file', file: draft.file, order, is_cover: isCover,
        })
      } else {
        const trimmed = draft.url.trim()
        if (!trimmed) return
        created = await createGalleryImage(pageId, blockId, {
          kind: 'url', external_url: trimmed, order, is_cover: isCover,
        })
      }
      setImages((prev) => [...prev, created])
      removeDraft(draftId)
    } catch (err) {
      toast.error(readApiError(err) ?? t('pages.gallery.uploadError', { defaultValue: 'Could not upload image' }))
      setDrafts((prev) => prev.map((d) => (
        d.draftId === draftId ? { ...d, uploading: false } : d
      )))
    }
  }

  const updateTranslation = useCallback(async (
    img: PageBlockGalleryImage, patch: TranslationPatch,
  ) => {
    // Snapshot pre-optimistic state so we can roll back on failure.
    // The closure write inside the setter updater violates the literal
    // "updaters must be pure" rule, but it is idempotent: React (incl.
    // StrictMode double-invoke and Concurrent re-renders) invokes the
    // updater with the same `prev` for one commit attempt, so `snapshot`
    // settles to the pre-write state. Using a ref outside the updater
    // would re-introduce the stale-closure bug we already fixed for
    // back-to-back actions.
    let snapshot: PageBlockGalleryImage | undefined
    setImages((prev) => prev.map((x) => {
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
      setImages((prev) => prev.map((x) => x.id === img.id ? {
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
        setImages((prev) => prev.map((x) => x.id === img.id ? restore : x))
      }
    }
  }, [pageId, blockId, locale, t, setImages])

  const setCover = useCallback(async (img: PageBlockGalleryImage) => {
    let snapshot: PageBlockGalleryImage[] | undefined
    setImages((prev) => {
      snapshot = prev
      return prev.map((x) => ({ ...x, is_cover: x.id === img.id }))
    })
    try {
      const saved = await updateGalleryImage(pageId, blockId, img.id, { is_cover: true })
      setImages((prev) => prev.map((x) => x.id === img.id ? saved : { ...x, is_cover: false }))
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not save' }))
      if (snapshot) {
        const restore = snapshot
        setImages(() => restore)
      }
    }
  }, [pageId, blockId, t, setImages])

  const replaceFile = useCallback(async (img: PageBlockGalleryImage, file: File) => {
    // No optimistic preview — the new file's bytes aren't yet a `/media/...`
    // URL and a blob URL preview would have to be tracked + revoked, which
    // is more complexity than the rare replace-image flow warrants. Show
    // the row's spinner via the local `replacing` state in GalleryImageRow,
    // then swap the saved row in when the BE returns.
    try {
      // Clear any prior `external_url` so the BE's mutual-exclusion check
      // accepts the new image upload on rows that previously stored a URL.
      const saved = await updateGalleryImage(
        pageId, blockId, img.id, { external_url: '' }, file,
      )
      setImages((prev) => prev.map((x) => x.id === img.id ? saved : x))
    } catch (err) {
      toast.error(readApiError(err) ?? t('pages.gallery.uploadError', { defaultValue: 'Could not upload image' }))
    }
  }, [pageId, blockId, t, setImages])

  const removeImage = useCallback(async (img: PageBlockGalleryImage) => {
    let snapshot: PageBlockGalleryImage[] | undefined
    setImages((prev) => {
      snapshot = prev
      return prev.filter((x) => x.id !== img.id)
    })
    try {
      await deleteGalleryImage(pageId, blockId, img.id)
      toast.success(t('pages.gallery.deleted', { defaultValue: 'Image deleted' }))
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not delete' }))
      if (snapshot) {
        const restore = snapshot
        setImages(() => restore)
      }
    }
  }, [pageId, blockId, t, setImages])

  const move = useCallback(async (img: PageBlockGalleryImage, delta: -1 | 1) => {
    // Compute the reorder from inside the updater so rapid clicks chain
    // off the most-recent state, not a closure snapshot of `sorted`.
    let snapshot: PageBlockGalleryImage[] | undefined
    let items: { id: string; order: number }[] = []
    setImages((prev) => {
      snapshot = prev
      const prevSorted = prev.toSorted((a, b) => {
        if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1
        return a.order - b.order
      })
      const idx = prevSorted.findIndex((x) => x.id === img.id)
      const targetIdx = idx + delta
      if (idx === -1 || targetIdx < 0 || targetIdx >= prevSorted.length) {
        return prev
      }
      const reordered = [...prevSorted]
      ;[reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]]
      items = reordered.map((x, i) => ({ id: x.id, order: i }))
      return reordered.map((x, i) => ({ ...x, order: i }))
    })
    if (items.length === 0) return
    try {
      const saved = await reorderGalleryImages(pageId, blockId, items)
      setImages(() => saved)
    } catch (err) {
      toast.error(readApiError(err) ?? t('common.saveError', { defaultValue: 'Could not reorder' }))
      if (snapshot) {
        const restore = snapshot
        setImages(() => restore)
      }
    }
  }, [pageId, blockId, t, setImages])

  return (
    <div className="cmp-gallery-images-editor space-y-2">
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

      {sorted.map((img, idx) => (
        <GalleryImageRow
          key={img.id}
          img={img}
          locale={locale}
          isFirst={idx === 0}
          isLast={idx === sorted.length - 1}
          linkDestinations={linkDestinations}
          onTranslationPatch={updateTranslation}
          onSetCover={setCover}
          onMove={move}
          onRemove={setPendingRemove}
          onReplaceFile={replaceFile}
        />
      ))}

      <AlertDialog
        open={pendingRemove !== null}
        onOpenChange={(open) => !open && setPendingRemove(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.gallery.confirmDeleteTitle', { defaultValue: 'Delete image?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.gallery.confirmDeleteDescription', {
                defaultValue:
                  'The image and its alt/caption texts will be permanently deleted. This cannot be undone.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const img = pendingRemove
                setPendingRemove(null)
                if (img) void removeImage(img)
              }}
            >
              {t('common.delete', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
