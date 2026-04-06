import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Bot, LogOut, Menu } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth'

export function DashboardPage() {
  const { t } = useTranslation()
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="hidden w-64 flex-col border-r bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex h-14 items-center gap-2 border-b border-sidebar-border px-4">
          <Bot className="h-6 w-6" />
          <span className="text-lg font-bold">{t('common.appName')}</span>
        </div>
        <nav className="flex-1 p-4">
          <p className="text-sm text-sidebar-foreground/60">
            {t('dashboard.navPlaceholder')}
          </p>
        </nav>
      </aside>

      {/* Main */}
      <div className="flex flex-1 flex-col">
        {/* Header */}
        <header className="flex h-14 items-center justify-between border-b px-4">
          <Button variant="ghost" size="icon" className="lg:hidden">
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex-1" />
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">
              {user?.first_name || user?.username}
            </span>
            <Button variant="ghost" size="icon" onClick={handleLogout}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Content */}
        <main className="flex-1 p-6">
          <h1 className="text-2xl font-bold">
            {t('dashboard.welcome')}{user?.first_name ? `, ${user.first_name}` : ''}
          </h1>
          <p className="mt-2 text-muted-foreground">
            {t('dashboard.emptyMessage')}
          </p>
        </main>
      </div>
    </div>
  )
}
