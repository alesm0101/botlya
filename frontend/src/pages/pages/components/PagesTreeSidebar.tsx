import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { FileText, Plus, Search } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { canDelete, canEdit } from '@/lib/permissions'
import { buildTree } from '@/lib/page-tree'
import { deletePage, updatePage, type Page } from '@/lib/pages'
import { useActiveWorkspace } from '@/stores/workspace'
import { useAuthStore } from '@/stores/auth'
import { usePagesContext } from '../pages-context'
import { PageTreeRow } from './PageTreeRow'

const LOCALE_LABELS: Record<string, string> = {
  es: 'ES', en: 'EN', pt: 'PT', fr: 'FR', de: 'DE', it: 'IT',
}

function filterPages(pages: Page[], query: string): Page[] {
  if (!query.trim()) return pages
  const q = query.toLowerCase()
  const byId = new Map(pages.map((p) => [p.id, p]))
  const matches = new Set<number>()
  for (const page of pages) {
    if (page.title.toLowerCase().includes(q) || page.slug.toLowerCase().includes(q)) {
      matches.add(page.id)
      let parentId = page.parent
      while (parentId != null) {
        matches.add(parentId)
        parentId = byId.get(parentId)?.parent ?? null
      }
    }
  }
  return pages.filter((p) => matches.has(p.id))
}

export function PagesTreeSidebar() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const deleteAllowed = canDelete(user)
  const workspace = useActiveWorkspace()

  const { pages, loading, error: contextError, upsertPage, removePage, locale, supportedLocales, setLocale } = usePagesContext()

  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<Page | null>(null)
  const [savingIds, setSavingIds] = useState<Set<number>>(new Set())
  const [actionError, setActionError] = useState<string | null>(null)
  const isSaving = (id: number) => savingIds.has(id)
  const markSaving = (id: number, on: boolean) =>
    setSavingIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const filtered = useMemo(() => filterPages(pages, search), [pages, search])
  const tree = useMemo(() => buildTree(filtered), [filtered])
  const error = actionError ?? contextError
  const currentPageId = (() => {
    const match = location.pathname.match(/^\/pages\/(\d+)/)
    return match ? Number(match[1]) : null
  })()
  const hasChildrenCount = (pageId: number) =>
    pages.filter((p) => p.parent === pageId).length

  // Auto-expand parents of the page in the URL.
  useMemo(() => {
    const match = location.pathname.match(/^\/pages\/(\d+)/)
    if (!match) return
    const id = Number(match[1])
    const target = pages.find((p) => p.id === id)
    if (!target) return
    let parentId = target.parent
    setExpanded((prev) => {
      const next = new Set(prev)
      while (parentId != null) {
        next.add(parentId)
        const parent = pages.find((p) => p.id === parentId)
        parentId = parent?.parent ?? null
      }
      return next
    })
  }, [location.pathname, pages])

  const handleToggleExpand = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleToggleActive = async (page: Page) => {
    markSaving(page.id, true)
    setActionError(null)
    try {
      const nextStatus = page.status === 'active' ? 'draft' : 'active'
      const updated = await updatePage(page.id, { status: nextStatus })
      upsertPage(updated)
      toast.success(updated.status === 'active' ? t('pages.toasts.activated') : t('pages.toasts.deactivated'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      const msg = apiError.detail ?? t('pages.errors.save')
      setActionError(msg)
      toast.error(msg)
    } finally {
      markSaving(page.id, false)
    }
  }

  const swapOrder = async (a: Page, b: Page) => {
    markSaving(a.id, true)
    markSaving(b.id, true)
    setActionError(null)
    try {
      const [updatedA, updatedB] = await Promise.all([
        updatePage(a.id, { order: b.order }),
        updatePage(b.id, { order: a.order }),
      ])
      upsertPage(updatedA)
      upsertPage(updatedB)
      toast.success(t('pages.toasts.reordered'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      const msg = apiError.detail ?? t('pages.errors.save')
      setActionError(msg)
      toast.error(msg)
    } finally {
      markSaving(a.id, false)
      markSaving(b.id, false)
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
    const target = pendingDelete
    markSaving(target.id, true)
    setActionError(null)
    try {
      await deletePage(target.id)
      removePage(target.id)
      setPendingDelete(null)
      toast.success(t('pages.toasts.deleted', { title: target.title }))
      // If we were viewing the deleted page, navigate back to the index
      if (location.pathname === `/pages/${target.id}`) {
        navigate('/pages')
      }
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      const msg = apiError.detail ?? t('pages.errors.save')
      setActionError(msg)
      toast.error(msg)
    } finally {
      markSaving(target.id, false)
    }
  }

  return (
    <>
      <div className="flex h-full flex-col gap-4 rounded-2xl bg-card p-6 border border-border">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-foreground">{t('pages.title')}</h1>
          <p className="truncate text-sm text-muted-foreground">
            {t('pages.subtitle', { workspace: workspace?.name ?? '...' })}
          </p>
        </div>

        {supportedLocales.length > 1 && (
          <div
            role="tablist"
            aria-label={t('pages.localeTabs', { defaultValue: 'Filter by language' })}
            className="flex gap-1 rounded-lg bg-muted p-1"
          >
            {supportedLocales.map((l) => {
              const isActive = l === locale
              return (
                <button
                  key={l}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setLocale(l)}
                  className={cn(
                    'flex-1 rounded-md px-3 py-1.5 text-xs font-semibold uppercase transition-colors',
                    isActive
                      ? 'bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {LOCALE_LABELS[l] ?? l.toUpperCase()}
                </button>
              )
            })}
          </div>
        )}

        {editAllowed && (
          <Button
            onClick={() => navigate(`/pages/new?locale=${locale}`)}
            className="w-full"
          >
            <Plus className="h-4 w-4" />
            {supportedLocales.length > 1
              ? t('pages.newPageInLocale', {
                  locale: LOCALE_LABELS[locale] ?? locale.toUpperCase(),
                  defaultValue: 'New page ({{locale}})',
                })
              : t('pages.newPage')}
          </Button>
        )}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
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

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col gap-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : tree.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
              <FileText className="h-10 w-10 text-slate-300" />
              <p className="text-sm text-muted-foreground">
                {search ? t('pages.searchEmpty') : t('pages.empty')}
              </p>
            </div>
          ) : (
            <ul className="overflow-hidden rounded-lg border border-border">
              {tree.map((node, idx) => (
                <PageTreeRow
                  key={node.page.id}
                  node={node}
                  expanded={expanded}
                  currentPageId={currentPageId}
                  onToggleExpand={handleToggleExpand}
                  onToggleActive={handleToggleActive}
                  onMoveUp={handleMoveUp}
                  onMoveDown={handleMoveDown}
                  onDelete={setPendingDelete}
                  canEdit={editAllowed}
                  canDelete={deleteAllowed}
                  isFirstSibling={idx === 0}
                  isLastSibling={idx === tree.length - 1}
                  isSaving={isSaving}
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
            <Button
              variant="outline"
              onClick={() => setPendingDelete(null)}
              disabled={pendingDelete ? isSaving(pendingDelete.id) : false}
            >
              {t('pages.editor.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={pendingDelete ? isSaving(pendingDelete.id) : false}
            >
              {t('pages.editor.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
