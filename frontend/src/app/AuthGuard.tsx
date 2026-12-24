import { useEffect } from 'react'
import { Navigate, Outlet } from 'react-router'
import { useAuthStore } from '@/shared/stores/auth'
import { Skeleton } from '@/shared/ui/skeleton'

function DashboardSkeleton() {
  return (
    <div className="cmp-dashboard-skeleton flex h-screen bg-background">
      {/* Sidebar skeletons (desktop) */}
      <div className="hidden gap-3 p-5 pr-0 lg:flex">
        <Skeleton className="h-full w-14 rounded-2xl" />
        <Skeleton className="h-full w-60 rounded-2xl" />
      </div>
      {/* Main area */}
      <div className="flex flex-1 flex-col gap-4 p-5 lg:p-6">
        <Skeleton className="h-12 w-full lg:h-16" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
        <Skeleton className="h-64" />
      </div>
    </div>
  )
}

export function AuthGuard() {
  const { user, initializing, fetchUser } = useAuthStore()

  useEffect(() => {
    void fetchUser()
  }, [fetchUser])

  if (initializing) {
    return <DashboardSkeleton />
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  return <Outlet />
}
