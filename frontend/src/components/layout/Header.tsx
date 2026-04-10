import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { Bell, ChevronsUpDown, LogOut, Settings, User as UserIcon } from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { Breadcrumb } from './Breadcrumb'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'

function NotificationsMenu() {
  const { t } = useTranslation()

  const notifications = [
    {
      id: 1,
      title: t('header.notif.welcomeTitle'),
      message: t('header.notif.welcomeMessage'),
      time: '2m',
      unread: true,
    },
  ]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            className="relative rounded-md p-1 outline-none transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-200"
            aria-label={t('header.notifications')}
          >
            <Bell className="h-5 w-5 text-slate-400" />
            {notifications.some((n) => n.unread) && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-slate-50" />
            )}
          </button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <p className="text-sm font-medium text-slate-900">
            {t('header.notifications')}
          </p>
          <button className="text-xs text-indigo-500 hover:underline">
            {t('header.markAllRead')}
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto">
          {notifications.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">
              {t('header.noNotifications')}
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className="flex items-start gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0 hover:bg-slate-50"
              >
                {n.unread && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-500" />
                )}
                <div className="flex-1">
                  <p className="text-sm font-medium text-slate-900">{n.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{n.message}</p>
                  <p className="mt-1 text-xs text-slate-400">{n.time}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function UserMenu() {
  const { t } = useTranslation()
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  const initial = (user?.first_name?.[0] || user?.username?.[0] || 'A').toUpperCase()
  const displayName =
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
    user?.username ||
    ''

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            className="rounded-full outline-none transition-shadow hover:ring-2 hover:ring-indigo-200 focus-visible:ring-2 focus-visible:ring-indigo-300"
            aria-label={t('header.userMenu')}
          >
            <Avatar>
              <AvatarFallback className="bg-indigo-500 text-sm font-semibold uppercase text-white">
                {initial}
              </AvatarFallback>
            </Avatar>
          </button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-56 p-0">
        <DropdownMenuLabel className="border-b border-slate-100 px-4 py-3">
          <p className="truncate text-sm font-medium text-slate-900">{displayName}</p>
          <p className="truncate text-xs font-normal text-slate-500">{user?.email}</p>
        </DropdownMenuLabel>
        <div className="p-1">
          <DropdownMenuItem onClick={() => navigate('/settings')}>
            <UserIcon className="h-4 w-4" />
            {t('header.profile')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigate('/settings')}>
            <Settings className="h-4 w-4" />
            {t('nav.settings')}
          </DropdownMenuItem>
        </div>
        <DropdownMenuSeparator />
        <div className="p-1">
          <DropdownMenuItem variant="destructive" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            {t('header.logout')}
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Header() {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 lg:static lg:z-auto lg:mx-6 lg:bg-transparent lg:px-0 lg:py-4">
      {/* Mobile: logo */}
      <div className="flex items-center gap-2 lg:hidden">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
          <span className="text-base font-bold text-white">B</span>
        </div>
        <span className="text-lg font-semibold text-slate-900">Botlya</span>
      </div>

      {/* Desktop: breadcrumb */}
      <Breadcrumb className="hidden lg:flex" />

      {/* Right side */}
      <div className="flex items-center gap-4">
        {/* Mobile: workspace switcher only */}
        <button className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-sm ring-1 ring-slate-200 transition-colors hover:bg-slate-200 lg:hidden">
          <div className="flex h-5.5 w-5.5 items-center justify-center rounded bg-indigo-500">
            <span className="text-[10px] font-bold text-white">M</span>
          </div>
          <span className="font-medium text-slate-700">My Store</span>
          <ChevronsUpDown className="h-3.5 w-3.5 text-slate-400" />
        </button>
        {/* Desktop: bell + avatar */}
        <div className="hidden lg:block">
          <NotificationsMenu />
        </div>
        <div className="hidden lg:block">
          <UserMenu />
        </div>
      </div>
    </header>
  )
}
