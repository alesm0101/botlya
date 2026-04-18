import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { Ellipsis } from 'lucide-react'
import { mobileTabItems } from '@/config/navigation'
import { useSidebarStore } from '@/stores/sidebar'
import { cn } from '@/lib/utils'

export function MobileBottomNav() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const { openMobileMenu } = useSidebarStore()

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/'
    return location.pathname.startsWith(path)
  }

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-20 flex items-center justify-around border-t border-border bg-card pb-4 pt-2 lg:hidden">
      {mobileTabItems.map((item) => {
        const Icon = item.icon
        const active = isActive(item.path)
        return (
          <button
            key={item.id}
            onClick={() => navigate(item.path)}
            className={cn(
              'flex flex-col items-center gap-1',
              active ? 'text-indigo-500' : 'text-muted-foreground',
            )}
          >
            <Icon className="h-[22px] w-[22px]" />
            <span className={cn('text-[10px]', active && 'font-semibold')}>
              {t(item.labelKey)}
            </span>
          </button>
        )
      })}
      <button
        onClick={openMobileMenu}
        className="flex flex-col items-center gap-1 text-muted-foreground"
      >
        <Ellipsis className="h-[22px] w-[22px]" />
        <span className="text-[10px]">{t('nav.more')}</span>
      </button>
    </nav>
  )
}
