import { useTranslation } from 'react-i18next'
import { Outlet, useLocation } from 'react-router'
import { Loader2 } from 'lucide-react'
import { WorkspaceRail } from './WorkspaceRail'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { MobileBottomNav } from './MobileBottomNav'
import { MobileFullscreenMenu } from './MobileFullscreenMenu'
import { HijackBanner } from './HijackBanner'
import { StaffBanner } from './StaffBanner'
import { CreateWorkspaceDialog } from '@/features/workspaces/components/CreateWorkspaceDialog'
import { EditWorkspaceModal } from '@/features/workspaces/components/EditWorkspaceModal'
import { Button } from '@/shared/ui/button'
import { StaffPickTenant } from '@/features/workspaces/components/StaffPickTenant'
import { isPlatformStaff } from '@/shared/lib/permissions'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveTenantId, useWorkspaceStore } from '@/shared/stores/workspace'

/** Routes that don't depend on a workspace (staff can reach them before
 *  picking a tenant). */
const WORKSPACE_FREE_ROUTES = ['/profile']

export function DashboardLayout() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const fetched = useWorkspaceStore((s) => s.fetched)
  const activationFailed = useWorkspaceStore((s) => s.activationFailed)
  const workspacesLoading = useWorkspaceStore((s) => s.loading)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const activeTenantId = useActiveTenantId()
  const { pathname } = useLocation()
  // Platform staff with no (resolvable) active workspace pick a tenant
  // first — no arbitrary default (stores/workspace.ts). Until workspaces
  // load, show a spinner instead of pages that would query without one.
  const staffWithoutTenant = isPlatformStaff(user) && activeTenantId == null
    && !WORKSPACE_FREE_ROUTES.some((route) => pathname.startsWith(route))

  return (
    <div className="cmp-dashboard-layout flex h-screen flex-col bg-background">
      <HijackBanner />
      <StaffBanner />
      <div className="flex min-h-0 flex-1">
        {/* Desktop sidebar area (sticky, full height) */}
        <div className="hidden shrink-0 gap-3 p-5 pr-0 lg:flex">
          <WorkspaceRail />
          <Sidebar />
        </div>

        {/* Main scrollable area (header scrolls with content on desktop) */}
        <div className="flex flex-1 flex-col overflow-y-auto">
          <Header />
          <main className="flex min-h-0 flex-1 flex-col pb-20 lg:pb-0">
            {staffWithoutTenant && !fetched ? (
              <div role="status" className="flex flex-1 items-center justify-center">
                <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-muted-foreground" />
                <span className="sr-only">{t('common.loading')}</span>
              </div>
            ) : staffWithoutTenant ? <StaffPickTenant /> : activationFailed && activeTenantId == null ? (
              <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-sm text-muted-foreground">{t('workspace.activationFailed')}</p>
                <Button variant="outline" size="sm" onClick={() => void fetchWorkspaces()} disabled={workspacesLoading}>
                  {workspacesLoading && <Loader2 aria-hidden="true" className="mr-1 h-4 w-4 animate-spin" />}
                  {t('common.retry')}
                </Button>
              </div>
            ) : <Outlet />}
          </main>
        </div>
      </div>

      {/* Mobile navigation */}
      <MobileBottomNav />
      <MobileFullscreenMenu />

      {/* URL-driven modals (?modal=create-workspace, ?modal=edit-workspace) */}
      <CreateWorkspaceDialog />
      <EditWorkspaceModal />
    </div>
  )
}
