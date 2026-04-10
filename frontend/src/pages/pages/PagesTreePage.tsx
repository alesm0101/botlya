import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { FileText, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import {
  deletePage,
  listPages,
  updatePage,
  type Page,
} from '@/lib/pages'
import { buildTree } from '@/lib/page-tree'
import { canDelete as canDeleteRole, canEdit as canEditRole } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { PageTreeRow } from './components/PageTreeRow'

function filterPages(pages: Page[], query: string): Page[] {
  if (!query.trim()) return pages
  const q = query.toLowerCase()
  // Include any page whose title matches OR any of its ancestors match (so the tree path is preserved).
  const byId = new Map(pages.map((p) => [p.id, p]))
  const matches = new Set<number>()
  for (const page of pages) {
    if (page.title.toLowerCase().includes(q) || page.slug.toLowerCase().includes(q)) {
      matches.add(page.id)
      // include all ancestors
      let parentId = page.parent
      while (parentId != null) {
        matches.add(parentId)
        parentId = byId.get(parentId)?.parent ?? null
      }
    }
  }
  return pages.filter((p) => matches.has(p.id))
}

export function PagesTreePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const role = useAuthStore((s) => s.user?.role)
  const canEdit = canEditRole(role)
  const canDelete = canDeleteRole(role)

  const [pages, setPages] = useState<Page[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<Page | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    listPages()
      .then((list) => {
        if (cancelled) return
        setPages(list)
        // expand top-level by default
        setExpanded(new Set(list.filter((p) => p.parent == null).map((p) => p.id)))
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
  }, [t])

  const filtered = useMemo(() => filterPages(pages, search), [pages, search])
  const tree = useMemo(() => buildTree(filtered), [filtered])
  const hasChildrenCount = (pageId: number) =>
    pages.filter((p) => p.parent === pageId).length

  const handleToggleExpand = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleToggleActive = async (page: Page) => {
    setSaving(true)
    try {
      const updated = await updatePage(page.id, { active: !page.active })
      setPages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const swapOrder = async (a: Page, b: Page) => {
    setSaving(true)
    try {
      const [updatedA, updatedB] = await Promise.all([
        updatePage(a.id, { order: b.order }),
        updatePage(b.id, { order: a.order }),
      ])
      setPages((prev) =>
        prev.map((p) => (p.id === updatedA.id ? updatedA : p.id === updatedB.id ? updatedB : p)),
      )
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleMoveUp = async (page: Page) => {
    const siblings = pages
      .filter((p) => p.parent === page.parent)
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
    const idx = siblings.findIndex((p) => p.id === page.id)
    if (idx <= 0) return
    await swapOrder(page, siblings[idx - 1])
  }

  const handleMoveDown = async (page: Page) => {
    const siblings = pages
      .filter((p) => p.parent === page.parent)
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
    const idx = siblings.findIndex((p) => p.id === page.id)
    if (idx === -1 || idx >= siblings.length - 1) return
    await swapOrder(page, siblings[idx + 1])
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    setSaving(true)
    try {
      await deletePage(pendingDelete.id)
      setPages((prev) => prev.filter((p) => p.id !== pendingDelete.id))
      setPendingDelete(null)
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
        <div className="flex flex-col gap-4 rounded-2xl bg-white p-6 ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold text-slate-900">{t('pages.title')}</h1>
              <p className="text-sm text-slate-500">{t('pages.subtitle')}</p>
            </div>
            {canEdit && (
              <Button onClick={() => navigate('/pages/new')}>
                <Plus className="h-4 w-4" />
                {t('pages.newPage')}
              </Button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('pages.search')}
              className="pl-9"
            />
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {loading ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : tree.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-slate-200 py-12 text-center">
              <FileText className="h-10 w-10 text-slate-300" />
              <p className="text-sm text-slate-500">
                {search ? t('pages.searchEmpty') : t('pages.empty')}
              </p>
              {!search && canEdit && (
                <Button size="sm" onClick={() => navigate('/pages/new')}>
                  <Plus className="h-4 w-4" />
                  {t('pages.newPage')}
                </Button>
              )}
            </div>
          ) : (
            <ul className="overflow-hidden rounded-lg border border-slate-200">
              {tree.map((node, idx) => (
                <PageTreeRow
                  key={node.page.id}
                  node={node}
                  expanded={expanded}
                  onToggleExpand={handleToggleExpand}
                  onToggleActive={handleToggleActive}
                  onMoveUp={handleMoveUp}
                  onMoveDown={handleMoveDown}
                  onDelete={setPendingDelete}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  isFirstSibling={idx === 0}
                  isLastSibling={idx === tree.length - 1}
                  saving={saving}
                />
              ))}
            </ul>
          )}
        </div>
      </div>

      <Dialog open={!!pendingDelete} onOpenChange={(v) => !v && setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('pages.confirmDeleteTitle')}</DialogTitle>
            <DialogDescription>
              {pendingDelete && hasChildrenCount(pendingDelete.id) > 0
                ? t('pages.confirmDeleteWithChildren', {
                    title: pendingDelete.title,
                    count: hasChildrenCount(pendingDelete.id),
                  })
                : t('pages.confirmDeleteDescription', { title: pendingDelete?.title ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={saving}>
              {t('pages.editor.cancel')}
            </Button>
            <Button variant="destructive" onClick={handleConfirmDelete} disabled={saving}>
              {t('pages.editor.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
