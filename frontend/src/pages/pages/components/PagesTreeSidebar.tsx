import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Filter, Plus, Search, Trash } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup,
  DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useUrlFlag } from '@/hooks/useUrlFlag'
import { useUrlModal } from '@/hooks/useUrlModal'
import { AuditLogSheet } from '@/components/AuditLogSheet'
import { canDelete, canEdit } from '@/lib/permissions'
import { buildTree, displaySlug, displayTitle } from '@/lib/page-tree'
import { deletePage, updatePage, type Page, type Status } from '@/lib/pages'
import { useAuthStore } from '@/stores/auth'
import { usePagesContext } from '../pages-context'
import { PageTreeRow } from './PageTreeRow'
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

  const ALL_STATUSES: Status[] = ['draft', 'active', 'archived']
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<Set<Status>>(new Set(ALL_STATUSES))
  const [staleOnly, setStaleOnly] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<Page | null>(null)
  const [pendingDeactivate, setPendingDeactivate] = useState<Page | null>(null)
  const [pendingActivate, setPendingActivate] = useState<Page | null>(null)
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set())
  const [actionError, setActionError] = useState<string | null>(null)
  const newPageModal = useUrlFlag('new')
  const activityModal = useUrlModal('activity')
  const isSaving = (id: string) => savingIds.has(id)
  const markSaving = (id: string, on: boolean) =>
    setSavingIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const filtered = useMemo(() => {
    let result = filterPages(pages, search, defaultLocale)
    if (statusFilter.size !== ALL_STATUSES.length) {
      result = result.filter((p) => statusFilter.has(p.status))
    }
    if (staleOnly) {
      result = result.filter((p) =>
        p.translations.some((tr) => tr.translation_status === 'stale'),
      )
    }
    return result
  }, [pages, search, defaultLocale, statusFilter, staleOnly, ALL_STATUSES.length])
  const tree = useMemo(() => buildTree(filtered, defaultLocale), [filtered, defaultLocale])
  const isFiltering = statusFilter.size !== ALL_STATUSES.length || staleOnly
  const error = actionError ?? contextError
  const currentPageId = (() => {
    const match = location.pathname.match(/^\/pages\/([0-9a-f-]+)/)
    return match ? match[1] : null
  })()


  // When the route changes, expand the ancestors of the page it opens.
  // Adjusts state during render (tracked by `expandedForPath`) instead of
  // setting state inside `useMemo`, which React may re-run or skip.
  const [expandedForPath, setExpandedForPath] = useState<string | null>(null)
  if (expandedForPath !== location.pathname) {
    setExpandedForPath(location.pathname)
    const byId = new Map(pages.map((p) => [p.id, p]))
    const target = currentPageId ? byId.get(currentPageId) : undefined
    if (target) {
      let parentId = target.parent
      setExpanded((prev) => {
        const next = new Set(prev)
        while (parentId != null) {
          next.add(parentId)
          parentId = byId.get(parentId)?.parent ?? null
        }
        return next
      })
    }
  }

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
    // Going draft → active: confirm if any translation isn't published, so the
    // user knows which locales will (and won't) become visible.
    const hasUnpublished = page.translations.some((tr) => tr.translation_status !== 'published')
    if (hasUnpublished) {
      setPendingActivate(page)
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
    const updates = reordered.flatMap((p, i) =>
      p.order !== i ? [{ page: p, newOrder: i }] : [],
    )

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
      if (currentPageId === pendingDelete.id) void navigate('/pages')
    } catch {
      toast.error(t('pages.deleteError', { defaultValue: 'Could not delete page' }))
    }
    setPendingDelete(null)
  }

  return (
    <div className="cmp-pages-tree-sidebar flex h-full min-h-0 flex-col rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border p-3">
        <h2 className="text-sm font-semibold text-foreground">
          {t('pages.title', { defaultValue: 'Pages' })}
        </h2>
        <div className="flex items-center gap-1">
          <Button
            size="sm" variant="outline"
            onClick={() => navigate('/pages/trash')}
          >
            <Trash className="mr-1 h-4 w-4" />
            {t('pages.trashLink', { defaultValue: 'Trash' })}
          </Button>
          {editAllowed && (
            <Button size="sm" onClick={() => newPageModal.openFlag({ parent: null })}>
              <Plus className="mr-1 h-4 w-4" />
              {t('pages.newPage', { defaultValue: 'New page' })}
            </Button>
          )}
        </div>
      </div>

      <div className="border-b border-border p-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t('pages.search', { defaultValue: 'Search pages…' })}
              className="pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="icon"
                  className="relative shrink-0"
                  aria-label={t('pages.filter.button', { defaultValue: 'Filter' })}
                >
                  <Filter className="h-4 w-4" />
                  {isFiltering && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-500" />
                  )}
                </Button>
              }
            />
            <DropdownMenuContent align="end" sideOffset={6} className="w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {t('pages.filter.statusLabel', { defaultValue: 'Status' })}
                </DropdownMenuLabel>
                {ALL_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    closeOnClick={false}
                    onClick={() => {
                      setStatusFilter((prev) => {
                        const next = new Set(prev)
                        if (next.has(s)) next.delete(s)
                        else next.add(s)
                        return next
                      })
                    }}
                    className="flex items-center justify-between gap-3"
                  >
                    <span>{t(`pages.status.${s}`, { defaultValue: s })}</span>
                    <Switch checked={statusFilter.has(s)} className="pointer-events-none" />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {t('pages.filter.translationsLabel', { defaultValue: 'Translations' })}
                </DropdownMenuLabel>
                <DropdownMenuItem
                  closeOnClick={false}
                  onClick={() => setStaleOnly((v) => !v)}
                  className="flex items-center justify-between gap-3"
                >
                  <span>{t('pages.filter.staleOnly', { defaultValue: 'With stale translations' })}</span>
                  <Switch checked={staleOnly} className="pointer-events-none" />
                </DropdownMenuItem>
              </DropdownMenuGroup>
              {isFiltering && (
                <>
                  <DropdownMenuSeparator />
                  <button
                    type="button"
                    className="w-full px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground rounded-md"
                    onClick={() => {
                      setStatusFilter(new Set(ALL_STATUSES))
                      setStaleOnly(false)
                    }}
                  >
                    {t('pages.filter.reset', { defaultValue: 'Clear filters' })}
                  </button>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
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
        ) : error ? (
          // The Alert above already shows the error — render nothing here
          // instead of the "No pages yet" empty state, which would
          // mislead the user into thinking the workspace is empty when
          // actually the API call was rejected (403, 500, etc).
          null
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
                defaultLocale={defaultLocale}
                onToggleExpand={toggleExpand}
                onToggleActive={handleToggleActive}
                onMoveUp={(p) => handleMove(p, -1)}
                onMoveDown={(p) => handleMove(p, 1)}
                onDelete={setPendingDelete}
                onAddChild={(p) => {
                  setExpanded((prev) => new Set(prev).add(p.id))
                  newPageModal.openFlag({ parent: p.id })
                }}
                onShowActivity={(p) => activityModal.openModal({ modalId: p.id })}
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
              {t('pages.confirmUnpublishAllLocalesDescription', {
                defaultValue:
                  'The page will be hidden from the public site in every language. Per-locale publish state is preserved — when you reactivate the page, only translations marked as published will be visible again.',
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
        open={pendingActivate !== null}
        onOpenChange={(open) => !open && setPendingActivate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.confirmActivateTitle', { defaultValue: 'Publish this page?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.confirmActivateDescription', {
                defaultValue:
                  'Only translations marked as published will be visible publicly. Drafts stay hidden until you publish them per language.',
              })}
            </AlertDialogDescription>
            {pendingActivate && (() => {
              const visible = pendingActivate.translations.flatMap((tr) =>
                tr.translation_status === 'published' ? [tr.locale.toUpperCase()] : [],
              )
              const hidden = pendingActivate.translations.flatMap((tr) =>
                tr.translation_status !== 'published' ? [`${tr.locale.toUpperCase()} (${tr.translation_status})`] : [],
              )
              return (
                <div className="space-y-1.5 text-sm text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">
                      {t('pages.confirmActivateVisible', { defaultValue: 'Will be visible:' })}
                    </span>{' '}
                    <span className="font-mono">{visible.length > 0 ? visible.join(', ') : '—'}</span>
                  </p>
                  <p>
                    <span className="font-medium text-foreground">
                      {t('pages.confirmActivateHidden', { defaultValue: 'Will stay hidden:' })}
                    </span>{' '}
                    <span className="font-mono">{hidden.length > 0 ? hidden.join(', ') : '—'}</span>
                  </p>
                </div>
              )
            })()}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingActivate
                setPendingActivate(null)
                if (target) void applyStatusChange(target, 'active')
              }}
            >
              {t('pages.confirmActivateAction', { defaultValue: 'Publish' })}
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

      <AuditLogSheet
        open={activityModal.open}
        onOpenChange={(o) => !o && activityModal.closeModal()}
        modelName="Page"
        objectId={activityModal.modalId}
        title={(() => {
          const p = pages.find((page) => page.id === activityModal.modalId)
          return p ? displayTitle(p, defaultLocale) : undefined
        })()}
        createdAt={pages.find((p) => p.id === activityModal.modalId)?.created_at}
        updatedAt={pages.find((p) => p.id === activityModal.modalId)?.updated_at}
      />
    </div>
  )
}
