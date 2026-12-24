import { useCallback, useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate, useSearchParams } from 'react-router'
import { listPages, type Page } from './api'
import { MobileBreadcrumbBar } from '@/shared/components/Breadcrumb'
import { useUrlFlag } from '@/shared/hooks/useUrlFlag'
import { canEdit } from '@/shared/lib/permissions'
import { cn } from '@/shared/lib/utils'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'
import { PagesContext, type PagesContextValue } from './pages-context'
import { PagesTreeSidebar } from './components/PagesTreeSidebar'
import { PageDialog } from './components/PageDialog'

export function PagesLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const isAtRoot = location.pathname === '/pages' || location.pathname === '/pages/'
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)
  const workspace = useActiveWorkspace()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const supportedLocales = (workspace?.supported_locales ?? []).filter(Boolean)
  const defaultLocale = workspace?.default_locale ?? 'es'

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

  const [prevWorkspaceId, setPrevWorkspaceId] = useState<string | null>(activeWorkspaceId)
  const workspaceChanged = activeWorkspaceId !== prevWorkspaceId
  if (workspaceChanged) setPrevWorkspaceId(activeWorkspaceId)

  useEffect(() => {
    void refetch()
    if (workspaceChanged && !isAtRoot) {
      void navigate('/pages')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refetch, activeWorkspaceId])

  const newPageModal = useUrlFlag('new')
  const [searchParams] = useSearchParams()
  const newPageParent = newPageModal.open ? searchParams.get('parent') : null

  const upsertPage = useCallback((page: Page) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === page.id)
      if (idx === -1) return [...prev, page]
      const next = [...prev]
      next[idx] = page
      return next
    })
  }, [])

  const removePage = useCallback((id: string) => {
    setPages((prev) => prev.filter((p) => p.id !== id))
  }, [])

  const contextValue: PagesContextValue = useMemo(
    () => ({
      pages, loading, error, refetch, upsertPage, removePage,
      defaultLocale, supportedLocales,
    }),
    [pages, loading, error, refetch, upsertPage, removePage, defaultLocale, supportedLocales],
  )

  return (
    <PagesContext.Provider value={contextValue}>
      <MobileBreadcrumbBar />
      <div className="cmp-pages-layout flex h-full min-h-0 flex-col gap-4 p-4 lg:flex-row lg:p-6">
        <aside
          className={cn(
            'min-h-0 w-full lg:h-full lg:w-[28rem] lg:flex-shrink-0',
            !isAtRoot && 'hidden lg:block',
          )}
        >
          <PagesTreeSidebar />
        </aside>
        <main
          className={cn(
            'min-h-0 w-full flex-1 lg:h-full lg:overflow-y-auto',
            isAtRoot && 'hidden lg:block',
          )}
        >
          <Outlet />
        </main>
      </div>

      {editAllowed && newPageModal.open && (
        <PageDialog
          open
          onClose={() => newPageModal.closeFlag(['parent'])}
          mode={{ kind: 'create', parentId: newPageParent }}
        />
      )}
    </PagesContext.Provider>
  )
}
