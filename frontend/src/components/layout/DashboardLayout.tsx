import { Outlet, useLocation } from 'react-router'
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
import { useWorkspaceStore } from '@/stores/workspace'

/** Routes that don't depend on a workspace (staff can reach them before
 *  picking a tenant). */
const WORKSPACE_FREE_ROUTES = ['/profile']

export function DashboardLayout() {
  const user = useAuthStore((s) => s.user)
  const fetched = useWorkspaceStore((s) => s.fetched)
  const activeId = useWorkspaceStore((s) => s.activeId)
  const { pathname } = useLocation()
  // Platform staff with no active workspace pick a tenant first (no
  // arbitrary default; see stores/workspace.ts).
  const staffMustPickTenant = isPlatformStaff(user) && fetched && activeId == null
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
            {staffMustPickTenant ? <StaffPickTenant /> : <Outlet />}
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
