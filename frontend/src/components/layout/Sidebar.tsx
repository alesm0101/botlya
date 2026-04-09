import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { contentItems, systemItems, type NavItem } from '@/config/navigation'
import { cn } from '@/lib/utils'

function NavLink({ item, isActive }: { item: NavItem; isActive: boolean }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const Icon = item.icon
  const hasChildren = item.children && item.children.length > 0

  const isParentActive =
    item.path === '/'
      ? location.pathname === '/'
      : location.pathname.startsWith(item.path)

  const [expanded, setExpanded] = useState(isParentActive && hasChildren)

  const handleClick = () => {
    if (hasChildren) {
      setExpanded((prev) => !prev)
    } else {
      navigate(item.path)
    }
  }

  return (
    <div>
      <button
        onClick={handleClick}
        className={cn(
          'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
          isActive && !hasChildren
            ? 'bg-indigo-50 font-semibold text-indigo-500'
            : isParentActive && hasChildren
              ? 'font-medium text-slate-900'
              : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900',
        )}
      >
        <Icon className="h-5 w-5 shrink-0" />
        <span>{t(item.labelKey)}</span>
      </button>
      {hasChildren && expanded && (
        <div className="ml-4 flex flex-col gap-0.5 border-l border-slate-100 pl-4 pt-0.5">
          {item.children!.map((child) => {
            const childActive =
              child.path === item.path
                ? location.pathname === child.path
                : location.pathname.startsWith(child.path)
            return (
              <button
                key={child.id}
                onClick={() => navigate(child.path)}
                className={cn(
                  'rounded-md px-3 py-2 text-left text-sm transition-colors',
                  childActive
                    ? 'font-medium text-indigo-500'
                    : 'text-slate-500 hover:text-slate-900',
                )}
              >
                {t(child.labelKey)}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function Sidebar() {
  const location = useLocation()

  const isActive = (item: NavItem) => {
    if (item.children && item.children.length > 0) return false
    if (item.path === '/') return location.pathname === '/'
    return location.pathname.startsWith(item.path)
  }

  return (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto rounded-2xl bg-white p-4 shadow-lg shadow-slate-900/5 ring-1 ring-slate-200">
      <div className="mb-2 flex items-center gap-2.5 px-3 py-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
          <span className="text-base font-bold text-white">B</span>
        </div>
        <span className="text-lg font-semibold text-slate-900">Botlya</span>
      </div>
      <div className="flex flex-1 flex-col gap-0.5">
        {contentItems.map((item) => (
          <NavLink key={item.id} item={item} isActive={isActive(item)} />
        ))}
      </div>
      <div className="my-2 h-px bg-slate-100" />
      <div className="flex flex-col gap-0.5">
        {systemItems.map((item) => (
          <NavLink key={item.id} item={item} isActive={isActive(item)} />
        ))}
      </div>
    </nav>
  )
}
