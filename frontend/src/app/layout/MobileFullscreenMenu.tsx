import { useState, type ComponentType } from 'react'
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
import { Sheet, SheetContent } from '@/shared/ui/sheet'
import { Avatar, AvatarFallback } from '@/shared/ui/avatar'
import { shouldShowEmail, userDisplayName, userInitials } from '@/shared/lib/user'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/ui/collapsible'
import { Badge } from '@/shared/ui/badge'
import { contentItems, systemItems } from '@/shared/config/navigation'
import { useSidebarStore } from '@/app/stores/sidebar'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace } from '@/shared/stores/workspace'
import { canManageTeam } from '@/shared/lib/permissions'
import { cn } from '@/shared/lib/utils'
import type { NavItem } from '@/shared/config/navigation'

function MenuItemLeft({
  Icon, label, isParentActive,
}: {
  Icon: ComponentType<{ className?: string }>
  label: string
  isParentActive: boolean
}) {
  return (
    <div className="cmp-menu-item-left flex items-center gap-3.5">
      <Icon
        className={cn(
          'h-[22px] w-[22px]',
          isParentActive ? 'text-indigo-500' : 'text-muted-foreground',
        )}
      />
      <span
        className={cn(
          'text-base',
          isParentActive ? 'text-indigo-500' : 'text-foreground',
        )}
      >
        {label}
      </span>
    </div>
  )
}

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

  const label = t(item.labelKey)

  if (!hasChildren) {
    return (
      <div className="cmp-menu-item border-b border-border last:border-b-0">
        <button onClick={() => onNavigate(item.path)} className={triggerClasses}>
          <MenuItemLeft Icon={Icon} label={label} isParentActive={isParentActive} />
          <ChevronRight
            className={cn(
              'h-[18px] w-[18px]',
              isParentActive ? 'text-indigo-500' : 'text-muted-foreground',
            )}
          />
        </button>
      </div>
    )
  }

  return (
    <div className="cmp-menu-item border-b border-border last:border-b-0">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger
          // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- the trigger's children render inside this button and label it
          render={<button className={triggerClasses} />}
        >
          <MenuItemLeft Icon={Icon} label={label} isParentActive={isParentActive} />
          <ChevronDown
            className={cn(
              'h-[18px] w-[18px] transition-transform duration-200',
              isParentActive ? 'text-indigo-500' : 'text-muted-foreground',
              open && 'rotate-180',
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="flex flex-col bg-background/60">
            {item.children!.map((child) => {
              const childActive =
                child.path === item.path
                  ? location.pathname === child.path
                  : location.pathname.startsWith(child.path)
              return (
                <button
                  key={child.id}
                  onClick={() => onNavigate(child.path)}
                  className="flex items-center justify-between border-t border-border px-5 py-3 pl-[58px]"
                >
                  <span
                    className={cn(
                      'text-sm',
                      childActive ? 'text-indigo-500' : 'text-foreground',
                    )}
                  >
                    {t(child.labelKey)}
                  </span>
                  <ChevronRight
                    className={cn(
                      'h-4 w-4',
                      childActive ? 'text-indigo-500' : 'text-muted-foreground',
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
  const workspace = useActiveWorkspace()
  const showTeam = canManageTeam(user, workspace?.tenant)
  const visibleSystem = systemItems.filter((i) => (i.id === 'team' ? showTeam : true))

  const handleNavigate = (path: string) => {
    closeMobileMenu()
    void navigate(path)
  }

  const handleLogout = async () => {
    closeMobileMenu()
    try {
      await logout()
      toast.success(t('auth.toasts.loggedOut'))
      void navigate('/login', { replace: true })
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('auth.toasts.logoutError'))
    }
  }

  const initial = userInitials(user)
  const displayName = userDisplayName(user)

  return (
    <Sheet
      open={isMobileMenuOpen}
      onOpenChange={(open) => (open ? openMobileMenu() : closeMobileMenu())}
    >
      <SheetContent
        side="bottom"
        className="cmp-mobile-fullscreen-menu !h-[95dvh] gap-0 overflow-hidden rounded-t-2xl border-t-0 bg-background p-0 lg:hidden"
      >
        <div className="absolute inset-0 overflow-y-auto overscroll-contain">
          <div className="flex flex-col gap-3 px-4 pb-12 pt-12">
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

          <div className="overflow-hidden rounded-xl bg-card border border-border">
            {contentItems.map((item) => (
              <MenuItem key={item.id} item={item} onNavigate={handleNavigate} />
            ))}
          </div>

          <div className="overflow-hidden rounded-xl bg-card border border-border">
            {visibleSystem.map((item) => (
              <MenuItem key={item.id} item={item} onNavigate={handleNavigate} />
            ))}
          </div>

          {/* Notifications */}
          <div className="overflow-hidden rounded-xl bg-card border border-border">
            <button
              onClick={() => handleNavigate('/notifications')}
              className="flex w-full items-center justify-between px-5 py-4"
            >
              <div className="flex items-center gap-3.5">
                <Bell className="h-[22px] w-[22px] text-muted-foreground" />
                <span className="text-base text-foreground">
                  {t('header.notifications')}
                </span>
              </div>
              <span className="flex items-center gap-2">
                <Badge className="bg-rose-500 text-white">1</Badge>
                <ChevronRight className="h-[18px] w-[18px] text-muted-foreground" />
              </span>
            </button>
          </div>

          {/* User profile */}
          <div className="overflow-hidden rounded-xl bg-card border border-border">
            <div className="flex items-center gap-3 border-b border-border px-5 py-4">
              <Avatar size="lg">
                <AvatarFallback className="bg-indigo-500 text-sm font-semibold uppercase text-white">
                  {initial}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {displayName}
                </p>
                {shouldShowEmail(user) && (
                  <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                )}
              </div>
            </div>
            <button
              onClick={() => handleNavigate('/profile')}
              className="flex w-full items-center justify-between border-b border-border px-5 py-4"
            >
              <div className="flex items-center gap-3.5">
                <UserIcon className="h-[22px] w-[22px] text-muted-foreground" />
                <span className="text-base text-foreground">{t('header.profile')}</span>
              </div>
              <ChevronRight className="h-[18px] w-[18px] text-muted-foreground" />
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
        </div>
      </SheetContent>
    </Sheet>
  )
}
