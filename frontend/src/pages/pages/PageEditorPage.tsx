import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { createPage, getPage, updatePage, type Page, type PageWritable } from '@/lib/pages'
import { canDelete, canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useBreadcrumbStore } from '@/stores/breadcrumb'
import { usePagesContext } from './pages-context'
import { PageMetadataForm } from './components/PageMetadataForm'
import { BlocksEditor } from './components/BlocksEditor'

export function PageEditorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams<{ id?: string }>()
  const [searchParams] = useSearchParams()
  const isNew = !id
  const pageId = id ? Number(id) : null
  const initialParentId = isNew ? Number(searchParams.get('parent')) || null : null

  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const deleteAllowed = canDelete(user)
  const setBreadcrumbExtra = useBreadcrumbStore((s) => s.setExtraLabel)

  const { pages: allPages, upsertPage } = usePagesContext()

  const [page, setPage] = useState<Page | null>(null)
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  // Sync the local page state with the context (e.g. when the active toggle is
  // changed from the tree sidebar). We preserve local blocks since they may have
  // been edited via the BlocksEditor while the page is still loaded.
  useEffect(() => {
    if (isNew || pageId == null || !page) return
    const fromContext = allPages.find((p) => p.id === pageId)
    if (!fromContext) return
    if (
      fromContext.active === page.active &&
      fromContext.title === page.title &&
      fromContext.parent === page.parent &&
      fromContext.order === page.order
    ) {
      return
    }
    setPage((prev) => (prev ? { ...prev, ...fromContext, blocks: prev.blocks } : prev))
  }, [allPages, pageId, isNew, page])

  // Set the breadcrumb extra label to the page title (or "New page" when creating).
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
    // Optimistic update
    setPage({ ...page, active })
    try {
      const updated = await updatePage(page.id, { active })
      setPage((prev) => (prev ? { ...prev, ...updated, blocks: prev.blocks } : prev))
      upsertPage(updated)
      toast.success(active ? t('pages.toasts.activated') : t('pages.toasts.deactivated'))
    } catch (err: unknown) {
      // Revert on error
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
        const created = await createPage(data)
        upsertPage(created)
        toast.success(t('pages.toasts.created'))
        navigate(`/pages/${created.id}`, { replace: true })
      } else {
        const updated = await updatePage(pageId!, data)
        setPage(updated)
        upsertPage(updated)
        toast.success(t('pages.toasts.saved'))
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

  return (
    <div className="flex h-full w-full flex-col gap-4">
      <h1 className="text-lg font-semibold text-slate-900">
        {isNew ? t('pages.editor.newTitle') : page?.title || t('pages.editor.editTitle')}
      </h1>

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
      ) : (
        <div className="flex flex-col gap-4">
          {page && (
            <div className="flex items-center justify-between rounded-2xl bg-white p-4 ring-1 ring-slate-200">
              <div>
                <p className="text-sm font-medium text-slate-900">
                  {t('pages.fields.active')}
                </p>
                <p className="text-xs text-slate-500">{t('pages.fields.activeHint')}</p>
              </div>
              <Switch
                checked={page.active}
                onCheckedChange={handleToggleActive}
                disabled={!editAllowed}
                aria-label={t('pages.fields.active')}
              />
            </div>
          )}

          <PageMetadataForm
            page={page}
            allPages={allPages}
            saving={saving}
            canEdit={editAllowed || isNew}
            initialParentId={initialParentId}
            onSubmit={handleSubmit}
          />

          {page && (
            <BlocksEditor
              pageId={page.id}
              blocks={page.blocks}
              canEdit={editAllowed}
              canDelete={deleteAllowed}
              onChange={(blocks) => setPage({ ...page, blocks })}
            />
          )}
        </div>
      )}
    </div>
  )
}
