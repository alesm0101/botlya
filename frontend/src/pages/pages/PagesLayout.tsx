import { useCallback, useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { listPages, type Page } from '@/lib/pages'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { cn } from '@/lib/utils'
import { useWorkspaceStore } from '@/stores/workspace'
import { PagesContext, type PagesContextValue } from './pages-context'
import { PagesTreeSidebar } from './components/PagesTreeSidebar'

/**
 * Master-detail layout for /pages routes.
 *
 * Desktop: tree sidebar on the left, outlet (editor or empty state) on the right.
 * Mobile: only the tree shows at /pages, only the outlet shows at /pages/new and /pages/:id.
 */
export function PagesLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const isAtRoot = location.pathname === '/pages' || location.pathname === '/pages/'
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)

  const [pages, setPages] = useState<Page[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await listPages()
      setPages(list)
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? 'Could not load pages')
    } finally {
      setLoading(false)
    }
  }, [])

  // Refetch on mount AND whenever the active workspace changes.
  // Also, if the user is currently editing a page (/pages/:id), navigate
  // back to /pages so we don't try to render a page that belongs to the
  // previous workspace.
  useEffect(() => {
    refetch()
    if (!isAtRoot && location.pathname !== '/pages/new') {
      navigate('/pages')
    }
    // Intentionally exclude `location.pathname` and `navigate` from deps:
    // we only want to navigate when the workspace changes, not on every route change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refetch, activeWorkspaceId])

  const upsertPage = useCallback((page: Page) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === page.id)
      if (idx === -1) return [...prev, page]
      const next = [...prev]
      next[idx] = page
      return next
    })
  }, [])

  const removePage = useCallback((id: number) => {
    setPages((prev) => prev.filter((p) => p.id !== id))
  }, [])

  const contextValue: PagesContextValue = useMemo(
    () => ({ pages, loading, error, refetch, upsertPage, removePage }),
    [pages, loading, error, refetch, upsertPage, removePage],
  )

  return (
    <PagesContext.Provider value={contextValue}>
      <MobileBreadcrumbBar />
      <div className="flex h-full min-h-0 flex-col gap-4 p-4 lg:flex-row lg:p-6">
        {/* Tree sidebar */}
        <aside
          className={cn(
            'min-h-0 w-full lg:h-full lg:w-96 lg:flex-shrink-0',
            !isAtRoot && 'hidden lg:block',
          )}
        >
          <PagesTreeSidebar />
        </aside>

        {/* Outlet (editor or empty state) */}
        <main
          className={cn(
            'min-h-0 w-full flex-1 lg:h-full lg:overflow-y-auto',
            isAtRoot && 'hidden lg:block',
          )}
        >
          <Outlet />
        </main>
      </div>
    </PagesContext.Provider>
  )
}
