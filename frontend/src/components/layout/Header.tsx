import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Bell, Check, ChevronsUpDown, LogOut, Plus, Settings, User as UserIcon } from 'lucide-react'
import { useUrlModal } from '@/hooks/useUrlModal'
import { isTenantOwner } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useActiveWorkspace, useWorkspaceStore, type Workspace } from '@/stores/workspace'
import { Breadcrumb } from './Breadcrumb'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { userDisplayName, userInitials } from '@/lib/user'

const WORKSPACE_COLORS = [
  'bg-indigo-500',
  'bg-emerald-500',
  'bg-amber-500',
  'bg-rose-500',
  'bg-cyan-500',
  'bg-fuchsia-500',
  'bg-slate-500',
]

function hashStringToIndex(s: string, len: number): number {
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h) + s.charCodeAt(i)
    h |= 0
  }
  return Math.abs(h) % len
}

function workspaceColor(workspace: Workspace): string {
  return WORKSPACE_COLORS[hashStringToIndex(workspace.id, WORKSPACE_COLORS.length)]
}

function workspaceInitial(workspace: Workspace): string {
  return (workspace.name[0] ?? '?').toUpperCase()
}

function MobileWorkspaceSwitcher() {
  const { t } = useTranslation()
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const switchWorkspace = useWorkspaceStore((s) => s.switchWorkspace)
  const active = useActiveWorkspace()
  const createModal = useUrlModal('create-workspace')
  const user = useAuthStore((s) => s.user)
  const canCreateWorkspace = isTenantOwner(user)
  const [open, setOpen] = useState(false)

  const handleSwitch = async (ws: { id: string; name: string }) => {
    try {
      await switchWorkspace(ws.id)
      toast.success(t('workspace.toasts.switched', { name: ws.name }))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('workspace.toasts.switchError'))
    }
  }

  if (!active) {
    return (
      <button
        className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm text-muted-foreground border border-border lg:hidden"
        disabled
      >
        <span>—</span>
      </button>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm border border-border transition-colors hover:bg-accent lg:hidden">
            <div className={cn('flex h-5.5 w-5.5 items-center justify-center rounded', workspaceColor(active))}>
              <span className="text-[10px] font-bold text-white">{workspaceInitial(active)}</span>
            </div>
            <span className="font-medium text-foreground">{active.name}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
        }
      />
      <PopoverContent align="end" sideOffset={8} className="w-64 p-2">
        <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {t('header.switchWorkspace')}
        </p>
        <div className="flex flex-col">
          {workspaces.map((ws) => (
            <button
              key={ws.id}
              onClick={() => ws.id !== active.id && handleSwitch(ws)}
              className="flex items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-background"
            >
              <div
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                  workspaceColor(ws),
                )}
              >
                <span className="text-xs font-bold text-white">{workspaceInitial(ws)}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{ws.name}</p>
                <p className="truncate text-xs text-muted-foreground">{ws.slug}</p>
              </div>
              {ws.id === active.id && <Check className="h-4 w-4 shrink-0 text-indigo-500" />}
            </button>
          ))}
        </div>
        {canCreateWorkspace && (
          <div className="mt-1 border-t border-border pt-1">
            <button
              onClick={() => {
                setOpen(false)
                createModal.openModal()
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-sm text-indigo-500 hover:bg-indigo-50"
            >
              <Plus className="h-4 w-4" />
              {t('nav.addWorkspace')}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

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
            className="relative rounded-md p-1 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-indigo-200"
            aria-label={t('header.notifications')}
          >
            <Bell className="h-5 w-5 text-muted-foreground" />
            {notifications.some((n) => n.unread) && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-background" />
            )}
          </button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-80 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-medium text-foreground">
            {t('header.notifications')}
          </p>
          <button className="text-xs text-indigo-500 hover:underline">
            {t('header.markAllRead')}
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto">
          {notifications.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t('header.noNotifications')}
            </p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-background"
              >
                {n.unread && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-indigo-500" />
                )}
                <div className="flex-1">
                  <p className="text-sm font-medium text-foreground">{n.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{n.message}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{n.time}</p>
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
    try {
      await logout()
      toast.success(t('auth.toasts.loggedOut'))
      navigate('/login', { replace: true })
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('auth.toasts.logoutError'))
    }
  }

  const initial = userInitials(user)
  const displayName = userDisplayName(user)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="rounded-full outline-none transition-shadow hover:ring-2 hover:ring-indigo-200 focus-visible:ring-2 focus-visible:ring-indigo-300"
        aria-label={t('header.userMenu')}
      >
        <Avatar>
          <AvatarFallback className="bg-indigo-500 text-sm font-semibold uppercase text-white">
            {initial}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-56 p-0">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="border-b border-border px-4 py-3">
            <p className="truncate text-sm font-medium text-foreground">{displayName}</p>
            <p className="truncate text-xs font-normal text-muted-foreground">{user?.email}</p>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuGroup className="p-1">
          <DropdownMenuItem onClick={() => navigate('/profile')}>
            <UserIcon className="h-4 w-4" />
            {t('header.profile')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigate('/settings')}>
            <Settings className="h-4 w-4" />
            {t('nav.settings')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup className="p-1">
          <DropdownMenuItem variant="destructive" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            {t('header.logout')}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function DesktopWorkspaceLabel() {
  const active = useActiveWorkspace()
  if (!active) return null

  return (
    <div className="hidden items-center gap-2 rounded-lg bg-muted px-3 py-1.5 border border-border lg:flex">
      <div className={cn('flex h-5 w-5 items-center justify-center rounded', workspaceColor(active))}>
        <span className="text-[10px] font-bold text-white">{workspaceInitial(active)}</span>
      </div>
      <span className="text-sm font-medium text-foreground">{active.name}</span>
    </div>
  )
}

export function Header() {
  return (
    <header className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-background px-5 py-3 lg:static lg:z-auto lg:mx-6 lg:bg-transparent lg:px-0 lg:py-4">
      {/* Mobile: logo */}
      <div className="flex items-center gap-2 lg:hidden">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
          <span className="text-base font-bold text-white">B</span>
        </div>
        <span className="text-lg font-semibold text-foreground">Botlya</span>
      </div>

      {/* Desktop: breadcrumb */}
      <Breadcrumb className="hidden lg:flex" />

      {/* Right side */}
      <div className="flex items-center gap-4">
        <MobileWorkspaceSwitcher />
        <DesktopWorkspaceLabel />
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
