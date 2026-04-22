import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Plus, Search } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { canDelete, canEdit } from '@/lib/permissions'
import { buildTree, displaySlug, displayTitle } from '@/lib/page-tree'
import { deletePage, updatePage, type Page } from '@/lib/pages'
import { useAuthStore } from '@/stores/auth'
import { usePagesContext } from '../pages-context'
import { PageTreeRow } from './PageTreeRow'
import { NewPageDialog } from './NewPageDialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'

function filterPages(pages: Page[], query: string, defaultLocale: string): Page[] {
  if (!query.trim()) return pages
  const q = query.toLowerCase()
  const byId = new Map(pages.map((p) => [p.id, p]))
  const matches = new Set<string>()
  for (const page of pages) {
    const title = displayTitle(page, defaultLocale).toLowerCase()
    const slug = displaySlug(page, defaultLocale).toLowerCase()
    if (title.includes(q) || slug.includes(q)) {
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

  const { pages, loading, error: contextError, upsertPage, removePage, defaultLocale } = usePagesContext()

  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<Page | null>(null)
  const [pendingDeactivate, setPendingDeactivate] = useState<Page | null>(null)
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set())
  const [actionError, setActionError] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [newParentId, setNewParentId] = useState<string | null>(null)
  const isSaving = (id: string) => savingIds.has(id)
  const markSaving = (id: string, on: boolean) =>
    setSavingIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const filtered = useMemo(() => filterPages(pages, search, defaultLocale), [pages, search, defaultLocale])
  const tree = useMemo(() => buildTree(filtered, defaultLocale), [filtered, defaultLocale])
  const error = actionError ?? contextError
  const currentPageId = (() => {
    const match = location.pathname.match(/^\/pages\/([0-9a-f-]+)/)
    return match ? match[1] : null
  })()

  // Set of ids on the path from root to the current page (including the page itself).
  const highlightedIds = useMemo(() => {
    const set = new Set<string>()
    let id: string | null = currentPageId
    while (id) {
      set.add(id)
      const page = pages.find((p) => p.id === id)
      id = page?.parent ?? null
    }
    return set
  }, [pages, currentPageId])

  // The topmost highlighted ancestor — its <li> renders the "block" background
  // + continuous left indigo line that spans the whole expanded subtree.
  const blockRootId = useMemo<string | null>(() => {
    if (!currentPageId) return null
    let id: string | null = currentPageId
    while (true) {
      const p = pages.find((x) => x.id === id)
      if (!p || !p.parent || !highlightedIds.has(p.parent)) return id
      id = p.parent
    }
  }, [pages, currentPageId, highlightedIds])

  useMemo(() => {
    const match = location.pathname.match(/^\/pages\/([0-9a-f-]+)/)
    if (!match) return
    const id = match[1]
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const applyStatusChange = async (page: Page, nextStatus: 'active' | 'draft') => {
    markSaving(page.id, true)
    try {
      const updated = await updatePage(page.id, { status: nextStatus })
      upsertPage(updated)
    } catch {
      setActionError(t('common.saveError', { defaultValue: 'Could not update' }))
    } finally {
      markSaving(page.id, false)
    }
  }

  const handleToggleActive = (page: Page) => {
    if (page.status === 'active') {
      // Going from active → draft: require explicit confirmation.
      setPendingDeactivate(page)
      return
    }
    void applyStatusChange(page, 'active')
  }

  const handleMove = async (page: Page, delta: -1 | 1) => {
    // Siblings sorted by their current effective order (ties broken by title/created_at).
    const siblings = pages
      .filter((p) => p.parent === page.parent)
      .sort(
        (a, b) =>
          a.order - b.order ||
          (a.created_at < b.created_at ? -1 : 1),
      )
    const idx = siblings.findIndex((p) => p.id === page.id)
    const targetIdx = idx + delta
    if (targetIdx < 0 || targetIdx >= siblings.length) return

    // Swap positions and re-assign sequential orders (0..N-1) so the change sticks
    // even when siblings currently share the same `order` value (e.g. all zeros).
    const reordered = [...siblings]
    ;[reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]]
    const updates = reordered
      .map((p, i) => ({ page: p, newOrder: i }))
      .filter((u) => u.page.order !== u.newOrder)

    const affectedIds = updates.map((u) => u.page.id)
    affectedIds.forEach((id) => markSaving(id, true))
    try {
      const results = await Promise.all(
        updates.map((u) => updatePage(u.page.id, { order: u.newOrder })),
      )
      results.forEach((updated) => upsertPage(updated))
    } catch {
      setActionError(t('common.saveError', { defaultValue: 'Could not update' }))
    } finally {
      affectedIds.forEach((id) => markSaving(id, false))
    }
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    try {
      await deletePage(pendingDelete.id)
      removePage(pendingDelete.id)
      toast.success(t('pages.deleted', { defaultValue: 'Page moved to trash' }))
      if (currentPageId === pendingDelete.id) navigate('/pages')
    } catch {
      toast.error(t('pages.deleteError', { defaultValue: 'Could not delete page' }))
    }
    setPendingDelete(null)
  }

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border p-3">
        <h2 className="text-sm font-semibold text-foreground">
          {t('pages.title', { defaultValue: 'Pages' })}
        </h2>
        {editAllowed && (
          <Button size="sm" onClick={() => { setNewParentId(null); setNewOpen(true) }}>
            <Plus className="mr-1 h-4 w-4" />
            {t('pages.newPage', { defaultValue: 'New page' })}
          </Button>
        )}
      </div>

      <div className="border-b border-border p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t('pages.search', { defaultValue: 'Search pages…' })}
            className="pl-8"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {error && (
        <div className="p-3">
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      )}

      <div className="flex-1 overflow-y-auto overflow-x-clip">
        {loading ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : tree.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            {search.trim()
              ? t('pages.searchEmpty', { defaultValue: 'No pages match your search' })
              : t('pages.empty', { defaultValue: 'No pages yet' })}
          </p>
        ) : (
          <ul>
            {tree.map((node, idx) => (
              <PageTreeRow
                key={node.page.id}
                node={node}
                expanded={expanded}
                currentPageId={currentPageId}
                blockRootId={blockRootId}
                defaultLocale={defaultLocale}
                onToggleExpand={toggleExpand}
                onToggleActive={handleToggleActive}
                onMoveUp={(p) => handleMove(p, -1)}
                onMoveDown={(p) => handleMove(p, 1)}
                onDelete={setPendingDelete}
                onAddChild={(p) => {
                  setExpanded((prev) => new Set(prev).add(p.id))
                  setNewParentId(p.id)
                  setNewOpen(true)
                }}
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

      <NewPageDialog
        open={newOpen}
        onOpenChange={(open) => {
          setNewOpen(open)
          if (!open) setNewParentId(null)
        }}
        parentId={newParentId}
      />

      <AlertDialog
        open={pendingDeactivate !== null}
        onOpenChange={(open) => !open && setPendingDeactivate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.confirmUnpublishTitle', { defaultValue: 'Unpublish this page?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.confirmUnpublishDescription', {
                defaultValue:
                  'The page will be hidden from the public site and moved to draft. You can publish it again anytime.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingDeactivate
                setPendingDeactivate(null)
                if (target) void applyStatusChange(target, 'draft')
              }}
            >
              {t('pages.confirmUnpublishAction', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.confirmDeleteTitle', { defaultValue: 'Move to trash' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete
                ? t('pages.confirmDeleteDescription', {
                    title: displayTitle(pendingDelete, defaultLocale),
                    defaultValue: 'Move "{{title}}" to trash?',
                  })
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete}>
              {t('common.delete', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
