import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import { ChevronDown } from 'lucide-react'
import { contentItems, systemItems, type NavItem } from '@/shared/config/navigation'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/ui/collapsible'
import { cn } from '@/shared/lib/utils'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace } from '@/shared/stores/workspace'
import { canManageTeam } from '@/shared/lib/permissions'

function NavLink({ item, isActive }: { item: NavItem; isActive: boolean }) {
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
  // When the route changes and this section becomes active, auto-open.
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname)
    if (hasChildren && isParentActive) setOpen(true)
  }

  const buttonClasses = cn(
    'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
    (isActive && !hasChildren) || (isParentActive && hasChildren)
      ? 'bg-indigo-50 font-medium text-indigo-500 ring-1 ring-indigo-100'
      : 'text-muted-foreground hover:bg-background hover:text-foreground',
  )

  if (!hasChildren) {
    return (
      <Link to={item.path} className={cn('cmp-nav-link', buttonClasses)}>
        <Icon className="h-5 w-5 shrink-0" />
        <span>{t(item.labelKey)}</span>
      </Link>
    )
  }

  return (
    <Collapsible className="cmp-nav-link" open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- the trigger's children render inside this button and label it
        render={<button className={buttonClasses} />}
      >
        <Icon className="h-5 w-5 shrink-0" />
        <span className="flex-1 text-left">{t(item.labelKey)}</span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 transition-transform duration-200',
            isParentActive ? 'text-indigo-500' : 'text-muted-foreground',
            open && 'rotate-180',
          )}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="ml-4 flex flex-col gap-0.5 border-l border-border pl-4 pt-0.5">
          {item.children!.map((child) => {
            const childActive =
              child.path === item.path
                ? location.pathname === child.path
                : location.pathname.startsWith(child.path)
            return (
              <Link
                key={child.id}
                to={child.path}
                className={cn(
                  'rounded-md px-3 py-2 text-left text-sm transition-colors',
                  childActive
                    ? 'text-indigo-500'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(child.labelKey)}
              </Link>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function Sidebar() {
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const workspace = useActiveWorkspace()
  const showTeam = canManageTeam(user, workspace?.tenant)

  const isActive = (item: NavItem) => {
    if (item.children && item.children.length > 0) return false
    if (item.path === '/') return location.pathname === '/'
    return location.pathname.startsWith(item.path)
  }

  const visibleSystem = systemItems.filter((i) => (i.id === 'team' ? showTeam : true))

  return (
    <nav className="cmp-sidebar flex flex-1 flex-col gap-1 overflow-y-auto rounded-2xl bg-card p-4 shadow-lg shadow-slate-900/5 border border-border">
      <div className="flex flex-1 flex-col gap-0.5">
        {contentItems.map((item) => (
          <NavLink key={item.id} item={item} isActive={isActive(item)} />
        ))}
      </div>
      <div className="my-2 h-px bg-muted" />
      <div className="flex flex-col gap-0.5">
        {visibleSystem.map((item) => (
          <NavLink key={item.id} item={item} isActive={isActive(item)} />
        ))}
      </div>
    </nav>
  )
}
