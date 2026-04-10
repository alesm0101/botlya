import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import {
  createPage,
  getPage,
  listPages,
  updatePage,
  type Page,
  type PageWritable,
} from '@/lib/pages'
import { canDelete as canDeleteRole, canEdit as canEditRole } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { PageMetadataForm } from './components/PageMetadataForm'
import { BlocksEditor } from './components/BlocksEditor'

export function PageEditorPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams<{ id?: string }>()
  const isNew = !id
  const pageId = id ? Number(id) : null

  const role = useAuthStore((s) => s.user?.role)
  const canEdit = canEditRole(role)
  const canDelete = canDeleteRole(role)

  const [page, setPage] = useState<Page | null>(null)
  const [allPages, setAllPages] = useState<Page[]>([])
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setError(null)
    Promise.all([isNew ? Promise.resolve(null) : getPage(pageId!), listPages()])
      .then(([p, all]) => {
        if (cancelled) return
        setPage(p)
        setAllPages(all)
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

  const handleSubmit = async (data: PageWritable) => {
    setSaving(true)
    setError(null)
    try {
      if (isNew) {
        const created = await createPage(data)
        navigate(`/pages/${created.id}`, { replace: true })
      } else {
        const updated = await updatePage(pageId!, data)
        setPage(updated)
        // refresh allPages so the parent picker reflects updates
        setAllPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-4 p-6 lg:p-8">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => navigate('/pages')}>
            <ArrowLeft className="h-4 w-4" />
            {t('pages.editor.back')}
          </Button>
          <h1 className="text-lg font-semibold text-slate-900">
            {isNew ? t('pages.editor.newTitle') : page?.title || t('pages.editor.editTitle')}
          </h1>
          <span className="w-16" />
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
        ) : (
          <>
            <PageMetadataForm
              page={page}
              allPages={allPages}
              saving={saving}
              canEdit={canEdit || isNew}
              onSubmit={handleSubmit}
            />

            {page && (
              <BlocksEditor
                pageId={page.id}
                blocks={page.blocks}
                canEdit={canEdit}
                canDelete={canDelete}
                onChange={(blocks) => setPage({ ...page, blocks })}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}
