import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  ChevronRight,
  ChevronDown,
  ArrowRight,
  Bell,
  User as UserIcon,
  LogOut,
} from 'lucide-react'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Badge } from '@/components/ui/badge'
import { contentItems, systemItems } from '@/config/navigation'
import { useSidebarStore } from '@/stores/sidebar'
import { useAuthStore } from '@/stores/auth'
import { cn } from '@/lib/utils'
import type { NavItem } from '@/config/navigation'

function MenuItem({
  item,
  onNavigate,
}: {
  item: NavItem
  onNavigate: (path: string) => void
}) {
  const { t } = useTranslation()
  const location = useLocation()
  const Icon = item.icon
  const hasChildren = !!item.children && item.children.length > 0

  const isParentActive =
    item.path === '/'
      ? location.pathname === '/'
      : location.pathname.startsWith(item.path)

  const [open, setOpen] = useState(isParentActive && hasChildren)
  const [prevPath, setPrevPath] = useState(location.pathname)

  // React-idiomatic "derive state during render" pattern.
  // Sync open state with the active section when the route changes.
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname)
    if (hasChildren) setOpen(isParentActive)
  }

  const triggerClasses = cn(
    'flex w-full items-center justify-between px-5 py-4',
    isParentActive && 'bg-indigo-50',
  )

  const renderLeft = () => (
    <div className="flex items-center gap-3.5">
      <Icon
        className={cn(
          'h-[22px] w-[22px]',
          isParentActive ? 'text-indigo-500' : 'text-slate-500',
        )}
      />
      <span
        className={cn(
          'text-base',
          isParentActive ? 'text-indigo-500' : 'text-slate-900',
        )}
      >
        {t(item.labelKey)}
      </span>
    </div>
  )

  if (!hasChildren) {
    return (
      <div className="border-b border-slate-100 last:border-b-0">
        <button onClick={() => onNavigate(item.path)} className={triggerClasses}>
          {renderLeft()}
          <ChevronRight
            className={cn(
              'h-[18px] w-[18px]',
              isParentActive ? 'text-indigo-500' : 'text-slate-400',
            )}
          />
        </button>
      </div>
    )
  }

  return (
    <div className="border-b border-slate-100 last:border-b-0">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger render={<button className={triggerClasses} />}>
          {renderLeft()}
          <ChevronDown
            className={cn(
              'h-[18px] w-[18px] transition-transform duration-200',
              isParentActive ? 'text-indigo-500' : 'text-slate-400',
              open && 'rotate-180',
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="flex flex-col bg-slate-50/60">
            {item.children!.map((child) => {
              const childActive =
                child.path === item.path
                  ? location.pathname === child.path
                  : location.pathname.startsWith(child.path)
              return (
                <button
                  key={child.id}
                  onClick={() => onNavigate(child.path)}
                  className="flex items-center justify-between border-t border-slate-100 px-5 py-3 pl-[58px]"
                >
                  <span
                    className={cn(
                      'text-sm',
                      childActive ? 'text-indigo-500' : 'text-slate-700',
                    )}
                  >
                    {t(child.labelKey)}
                  </span>
                  <ChevronRight
                    className={cn(
                      'h-4 w-4',
                      childActive ? 'text-indigo-500' : 'text-slate-400',
                    )}
                  />
                </button>
              )
            })}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

export function MobileFullscreenMenu() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { isMobileMenuOpen, openMobileMenu, closeMobileMenu } = useSidebarStore()
  const { user, logout } = useAuthStore()

  const handleNavigate = (path: string) => {
    closeMobileMenu()
    navigate(path)
  }

  const handleLogout = async () => {
    closeMobileMenu()
    try {
      await logout()
      toast.success(t('auth.toasts.loggedOut'))
      navigate('/login', { replace: true })
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('auth.toasts.logoutError'))
    }
  }

  const initial = (user?.first_name?.[0] || user?.username?.[0] || 'A').toUpperCase()
  const displayName =
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
    user?.username ||
    ''

  return (
    <Sheet
      open={isMobileMenuOpen}
      onOpenChange={(open) => (open ? openMobileMenu() : closeMobileMenu())}
    >
      <SheetContent
        side="bottom"
        className="!h-[95vh] gap-0 overflow-hidden rounded-t-2xl border-t-0 bg-slate-50 p-0 lg:hidden"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-8 pt-12">
          <button className="flex items-center justify-between rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-400 px-5 py-4">
            <div className="flex flex-col gap-1 text-left">
              <span className="text-sm font-semibold text-white">
                {t('nav.upgradePro')}
              </span>
              <span className="text-xs text-white/80">
                {t('nav.upgradeProSubtitle')}
              </span>
            </div>
            <ArrowRight className="h-5 w-5 text-white" />
          </button>

          <div className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            {contentItems.map((item) => (
              <MenuItem key={item.id} item={item} onNavigate={handleNavigate} />
            ))}
          </div>

          <div className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            {systemItems.map((item) => (
              <MenuItem key={item.id} item={item} onNavigate={handleNavigate} />
            ))}
          </div>

          {/* Notifications */}
          <div className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            <button
              onClick={() => handleNavigate('/notifications')}
              className="flex w-full items-center justify-between px-5 py-4"
            >
              <div className="flex items-center gap-3.5">
                <Bell className="h-[22px] w-[22px] text-slate-500" />
                <span className="text-base text-slate-900">
                  {t('header.notifications')}
                </span>
              </div>
              <span className="flex items-center gap-2">
                <Badge className="bg-rose-500 text-white">1</Badge>
                <ChevronRight className="h-[18px] w-[18px] text-slate-400" />
              </span>
            </button>
          </div>

          {/* User profile */}
          <div className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
            <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
              <Avatar size="lg">
                <AvatarFallback className="bg-indigo-500 text-sm font-semibold uppercase text-white">
                  {initial}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900">
                  {displayName}
                </p>
                <p className="truncate text-xs text-slate-500">{user?.email}</p>
              </div>
            </div>
            <button
              onClick={() => handleNavigate('/settings')}
              className="flex w-full items-center justify-between border-b border-slate-100 px-5 py-4"
            >
              <div className="flex items-center gap-3.5">
                <UserIcon className="h-[22px] w-[22px] text-slate-500" />
                <span className="text-base text-slate-900">{t('header.profile')}</span>
              </div>
              <ChevronRight className="h-[18px] w-[18px] text-slate-400" />
            </button>
            <button
              onClick={handleLogout}
              className="flex w-full items-center gap-3.5 px-5 py-4"
            >
              <LogOut className="h-[22px] w-[22px] text-rose-500" />
              <span className="text-base text-rose-500">{t('header.logout')}</span>
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
