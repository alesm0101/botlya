import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { X, ChevronRight, ChevronDown, ArrowRight } from 'lucide-react'
import { contentItems, systemItems } from '@/config/navigation'
import { useSidebarStore } from '@/stores/sidebar'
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

  const [expanded, setExpanded] = useState(isParentActive && hasChildren)

  useEffect(() => {
    if (hasChildren) setExpanded(isParentActive)
  }, [location.pathname, isParentActive, hasChildren])

  const handleClick = () => {
    if (hasChildren) {
      setExpanded((prev) => !prev)
    } else {
      onNavigate(item.path)
    }
  }

  return (
    <div className="border-b border-slate-100 last:border-b-0">
      <button
        onClick={handleClick}
        className={cn(
          'flex w-full items-center justify-between px-5 py-4',
          isParentActive && 'bg-indigo-50',
        )}
      >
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
        {hasChildren ? (
          <ChevronDown
            className={cn(
              'h-[18px] w-[18px] transition-transform duration-200',
              isParentActive ? 'text-indigo-500' : 'text-slate-400',
              expanded && 'rotate-180',
            )}
          />
        ) : (
          <ChevronRight
            className={cn(
              'h-[18px] w-[18px]',
              isParentActive ? 'text-indigo-500' : 'text-slate-400',
            )}
          />
        )}
      </button>
      {hasChildren && expanded && (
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
      )}
    </div>
  )
}

export function MobileFullscreenMenu() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { isMobileMenuOpen, closeMobileMenu } = useSidebarStore()

  const handleNavigate = (path: string) => {
    closeMobileMenu()
    navigate(path)
  }

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden
        onClick={closeMobileMenu}
        className={cn(
          'fixed inset-0 z-40 bg-slate-900/40 transition-opacity duration-300 ease-out lg:hidden',
          isMobileMenuOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />

      {/* Sheet */}
      <div
        aria-hidden={!isMobileMenuOpen}
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 flex h-[95vh] flex-col rounded-t-2xl bg-slate-50 shadow-2xl shadow-slate-900/20 transition-transform duration-300 ease-out lg:hidden',
          isMobileMenuOpen ? 'translate-y-0' : 'pointer-events-none translate-y-full',
        )}
      >
        <div className="flex items-center justify-end px-5 py-4">
          <button onClick={closeMobileMenu}>
            <X className="h-6 w-6 text-slate-900" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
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
        </div>
      </div>
    </>
  )
}
