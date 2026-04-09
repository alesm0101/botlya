import { Outlet } from 'react-router'
import { WorkspaceRail } from './WorkspaceRail'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { MobileBottomNav } from './MobileBottomNav'
import { MobileFullscreenMenu } from './MobileFullscreenMenu'

export function DashboardLayout() {
  return (
    <div className="flex h-screen bg-slate-50">
      {/* Desktop sidebar area */}
      <div className="hidden gap-3 p-5 pr-0 lg:flex">
        <WorkspaceRail />
        <Sidebar />
      </div>

      {/* Main content area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto pb-20 lg:pb-0">
          <Outlet />
        </main>
      </div>

      {/* Mobile navigation */}
      <MobileBottomNav />
      <MobileFullscreenMenu />
    </div>
  )
}
