import { Outlet } from 'react-router'
import { WorkspaceRail } from './WorkspaceRail'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { MobileBottomNav } from './MobileBottomNav'
import { MobileFullscreenMenu } from './MobileFullscreenMenu'
import { HijackBanner } from './HijackBanner'
import { StaffBanner } from './StaffBanner'
import { CreateWorkspaceDialog } from '@/components/workspace/CreateWorkspaceDialog'
import { EditWorkspaceModal } from '@/components/workspace/EditWorkspaceModal'

export function DashboardLayout() {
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
            <Outlet />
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
