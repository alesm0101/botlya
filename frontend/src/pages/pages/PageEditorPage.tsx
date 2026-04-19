import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { createPage, getPage, getPageTranslations, translatePage, updatePage, type Page, type PageWritable } from '@/lib/pages'
import { canDelete, canEdit } from '@/lib/permissions'
import { LocaleSwitcher } from '@/components/LocaleSwitcher'
import { useAuthStore } from '@/stores/auth'
import { useBreadcrumbStore } from '@/stores/breadcrumb'
import { usePagesContext } from './pages-context'
import { PageMetadataForm } from './components/PageMetadataForm'
import { BlocksEditor } from './components/BlocksEditor'
import { PagePreview } from './components/PagePreview'

export function PageEditorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams<{ id?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const isNew = !id
  const pageId = id ? Number(id) : null
  const initialParentId = isNew ? Number(searchParams.get('parent')) || null : null
  const newLocale = isNew ? searchParams.get('locale') : null
  const editParam = searchParams.get('edit') === '1'

  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const deleteAllowed = canDelete(user)
  const setBreadcrumbExtra = useBreadcrumbStore((s) => s.setExtraLabel)

  const { pages: allPages, upsertPage } = usePagesContext()

  const [page, setPage] = useState<Page | null>(null)
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editDialogOpen, setEditDialogOpen] = useState(isNew || editParam)
  const [formDirty, setFormDirty] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  // Open edit dialog when ?edit=1 appears (e.g. pencil click in tree).
  // Clear the param immediately so a refresh doesn't re-open.
  useEffect(() => {
    if (editParam) {
      setEditDialogOpen(true)
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('edit')
        return next
      }, { replace: true })
    }
  }, [editParam, setSearchParams])

  useEffect(() => {
    if (isNew) {
      setPage(null)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    getPage(pageId!)
      .then((p) => {
        if (cancelled) return
        setPage(p)
        setLoading(false)
      })
      .catch((err: { detail?: string }) => {
        if (cancelled) return
        setError(err.detail ?? t('pages.errors.load'))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isNew, pageId, t])

  // Sync the local page state with the context.
  useEffect(() => {
    if (isNew || pageId == null || !page) return
    const fromContext = allPages.find((p) => p.id === pageId)
    if (!fromContext) return
    if (
      fromContext.status === page.status &&
      fromContext.title === page.title &&
      fromContext.parent === page.parent &&
      fromContext.order === page.order
    ) {
      return
    }
    setPage((prev) => (prev ? { ...prev, ...fromContext, blocks: prev.blocks } : prev))
  }, [allPages, pageId, isNew, page])

  // Set the breadcrumb extra label.
  useEffect(() => {
    if (isNew) {
      setBreadcrumbExtra(t('pages.editor.newTitle'))
    } else if (page) {
      setBreadcrumbExtra(page.title)
    }
    return () => setBreadcrumbExtra(null)
  }, [isNew, page?.title, setBreadcrumbExtra, t])

  const handleToggleActive = async (active: boolean) => {
    if (!page) return
    const nextStatus = active ? 'active' : 'draft'
    setPage({ ...page, status: nextStatus })
    try {
      const updated = await updatePage(page.id, { status: nextStatus })
      setPage((prev) => (prev ? { ...prev, ...updated, blocks: prev.blocks } : prev))
      upsertPage(updated)
      toast.success(active ? t('pages.toasts.activated') : t('pages.toasts.deactivated'))
    } catch (err: unknown) {
      setPage(page)
      const apiError = err as { detail?: string }
      const msg = apiError.detail ?? t('pages.errors.save')
      setError(msg)
      toast.error(msg)
    }
  }

  const handleSubmit = async (data: PageWritable) => {
    setSaving(true)
    setError(null)
    try {
      if (isNew) {
        const payload = newLocale ? { ...data, locale: newLocale } : data
        const created = await createPage(payload)
        upsertPage(created)
        toast.success(t('pages.toasts.created'))
        navigate(`/pages/${created.id}`, { replace: true })
      } else {
        const updated = await updatePage(pageId!, data)
        setPage(updated)
        upsertPage(updated)
        toast.success(t('pages.toasts.saved'))
        setEditDialogOpen(false)
        setFormDirty(false)
      }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      const msg = apiError.detail ?? t('pages.errors.save')
      setError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  const handleRequestCloseEdit = () => {
    if (formDirty) {
      setConfirmDiscard(true)
    } else {
      setEditDialogOpen(false)
      if (isNew) navigate('/pages')
    }
  }

  const handleConfirmDiscard = () => {
    setConfirmDiscard(false)
    setEditDialogOpen(false)
    setFormDirty(false)
    if (isNew) navigate('/pages')
  }

  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-y-auto">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-foreground">
          {isNew ? t('pages.editor.newTitle') : page?.title || t('pages.editor.editTitle')}
        </h1>
        {!isNew && page && (
          <LocaleSwitcher
            currentLocale={page.locale}
            translationGroup={page.translation_group}
            fetchTranslations={() => getPageTranslations(pageId!)}
            buildEditUrl={(id) => `/pages/${id}`}
            translate={(locale, skip) => translatePage(pageId!, locale, skip)}
          />
        )}
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : page ? (
        <div className="flex flex-col gap-4">
          {/* Active toggle (live save) */}
          <div className="flex items-center justify-between rounded-2xl bg-card p-4 border border-border">
            <div>
              <p className="text-sm font-medium text-foreground">
                {t('pages.fields.active')}
              </p>
              <p className="text-xs text-muted-foreground">{t('pages.fields.activeHint')}</p>
            </div>
            <Switch
              checked={page.status === 'active'}
              onCheckedChange={handleToggleActive}
              disabled={!editAllowed}
              aria-label={t('pages.fields.active')}
            />
          </div>

          {/* Preview (default view) */}
          <PagePreview
            page={page}
            canEdit={editAllowed}
            onEdit={() => setEditDialogOpen(true)}
          />

          {/* Blocks editor (each block opens its own modal) */}
          <BlocksEditor
            pageId={page.id}
            blocks={page.blocks}
            canEdit={editAllowed}
            canDelete={deleteAllowed}
            onChange={(blocks) => setPage({ ...page, blocks })}
          />
        </div>
      ) : null}

      {/* Metadata edit dialog */}
      <Dialog open={editDialogOpen} onOpenChange={(v) => !v && handleRequestCloseEdit()}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden sm:max-w-lg">
          <DialogHeader className="shrink-0 px-4 pt-4">
            <DialogTitle>
              {isNew ? t('pages.editor.newTitle') : t('pages.editor.editTitle')}
            </DialogTitle>
            <DialogDescription>
              {t('pages.editor.editDescription')}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <PageMetadataForm
              page={page}
              allPages={allPages}
              saving={saving}
              canEdit={editAllowed || isNew}
              initialParentId={initialParentId}
              onSubmit={handleSubmit}
              onDirtyChange={setFormDirty}
              bare
            />
          </div>
          <DialogFooter className="shrink-0 border-t border-border px-4 pb-4 pt-3">
            <Button variant="outline" onClick={handleRequestCloseEdit} disabled={saving}>
              {t('pages.editor.cancel')}
            </Button>
            <Button
              onClick={() => {
                const form = document.getElementById('page-metadata-form') as HTMLFormElement | null
                form?.requestSubmit()
              }}
              disabled={saving || !formDirty}
            >
              {saving
                ? t('pages.editor.saving')
                : page
                  ? t('pages.editor.save')
                  : t('pages.editor.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm discard dialog */}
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
    </div>
  )
}
