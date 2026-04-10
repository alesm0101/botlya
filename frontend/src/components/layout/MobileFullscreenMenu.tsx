import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { X, ChevronRight, ArrowRight } from 'lucide-react'
import { contentItems, systemItems } from '@/config/navigation'
import { useSidebarStore } from '@/stores/sidebar'
import { cn } from '@/lib/utils'
import type { NavItem } from '@/config/navigation'

function MenuItem({ item, onNavigate }: { item: NavItem; onNavigate: (path: string) => void }) {
  const { t } = useTranslation()
  const Icon = item.icon

  return (
    <button
      onClick={() => onNavigate(item.path)}
      className="flex w-full items-center justify-between border-b border-slate-100 px-5 py-4 last:border-b-0"
    >
      <div className="flex items-center gap-3.5">
        <Icon className="h-[22px] w-[22px] text-slate-500" />
        <span className="text-base text-slate-900">{t(item.labelKey)}</span>
      </div>
      <ChevronRight className="h-[18px] w-[18px] text-slate-400" />
    </button>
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
          'fixed inset-x-0 bottom-0 z-50 flex h-[90vh] flex-col rounded-t-2xl bg-slate-50 shadow-2xl shadow-slate-900/20 transition-transform duration-300 ease-out lg:hidden',
          isMobileMenuOpen ? 'translate-y-0' : 'pointer-events-none translate-y-full',
        )}
      >
      <div className="flex items-center justify-between px-5 py-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500">
            <span className="text-base font-bold text-white">B</span>
          </div>
          <span className="text-lg font-semibold text-slate-900">Botlya</span>
        </div>
        <button onClick={closeMobileMenu}>
          <X className="h-6 w-6 text-slate-900" />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4">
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
