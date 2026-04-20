import { useCallback, useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router'
import { listPages, type Page } from '@/lib/pages'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { cn } from '@/lib/utils'
import { useActiveWorkspace, useWorkspaceStore } from '@/stores/workspace'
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
  const [searchParams, setSearchParams] = useSearchParams()
  const isAtRoot = location.pathname === '/pages' || location.pathname === '/pages/'
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)
  const workspace = useActiveWorkspace()
  const supportedLocales = (workspace?.supported_locales ?? []).filter(Boolean) as string[]
  const defaultLocale = workspace?.default_locale ?? 'es'
  const urlLocale = searchParams.get('locale')
  const locale = urlLocale && supportedLocales.includes(urlLocale) ? urlLocale : defaultLocale

  const setLocale = useCallback((next: string) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      if (next === defaultLocale) params.delete('locale')
      else params.set('locale', next)
      return params
    }, { replace: true })
  }, [setSearchParams, defaultLocale])

  const [pages, setPages] = useState<Page[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await listPages(locale)
      setPages(list)
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? 'Could not load pages')
    } finally {
      setLoading(false)
    }
  }, [locale])

  // Track previous workspace id to distinguish initial mount from actual switch.
  const [prevWorkspaceId, setPrevWorkspaceId] = useState<number | null>(activeWorkspaceId)
  const workspaceChanged = activeWorkspaceId !== prevWorkspaceId

  if (workspaceChanged) {
    setPrevWorkspaceId(activeWorkspaceId)
  }

  // Refetch on mount. When the workspace actually changes (not initial load),
  // also navigate back to /pages so we don't render a page from the old workspace.
  useEffect(() => {
    refetch()
    if (workspaceChanged && !isAtRoot && location.pathname !== '/pages/new') {
      navigate('/pages')
    }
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
    () => ({
      pages, loading, error, refetch, upsertPage, removePage,
      locale, supportedLocales, setLocale,
    }),
    [pages, loading, error, refetch, upsertPage, removePage, locale, supportedLocales, setLocale],
  )

  return (
    <PagesContext.Provider value={contextValue}>
      <MobileBreadcrumbBar />
      <div className="flex h-full min-h-0 flex-col gap-4 p-4 lg:flex-row lg:p-6">
        {/* Tree sidebar */}
        <aside
          className={cn(
            'min-h-0 w-full lg:h-full lg:w-[28rem] lg:flex-shrink-0',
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
