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
import { CreateWorkspaceDialog } from '@/components/workspace/CreateWorkspaceDialog'
import { EditWorkspaceModal } from '@/components/workspace/EditWorkspaceModal'
import { StaffPickTenant } from '@/components/workspace/StaffPickTenant'
import { isPlatformStaff } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useActiveTenantId, useWorkspaceStore } from '@/stores/workspace'

/** Routes that don't depend on a workspace (staff can reach them before
 *  picking a tenant). */
const WORKSPACE_FREE_ROUTES = ['/profile']

export function DashboardLayout() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const fetched = useWorkspaceStore((s) => s.fetched)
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
            ) : staffWithoutTenant ? <StaffPickTenant /> : <Outlet />}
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
