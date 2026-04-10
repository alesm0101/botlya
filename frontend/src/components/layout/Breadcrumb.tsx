import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { allItems } from '@/config/navigation'
import { cn } from '@/lib/utils'

function useBreadcrumbLabels(): [string, string] {
  const { t } = useTranslation()
  const location = useLocation()

  if (location.pathname === '/') {
    return [t('nav.dashboard'), t('nav.home')]
  }

  for (const item of allItems) {
    if (item.children) {
      const child = item.children.find(
        (c) => c.path === location.pathname && c.path !== item.path,
      )
      if (child) {
        return [t(item.labelKey), t(child.labelKey)]
      }
    }
    if (item.path !== '/' && location.pathname.startsWith(item.path)) {
      return [t(item.labelKey), t(item.labelKey)]
    }
  }

  return [t('nav.dashboard'), t('nav.home')]
}

interface BreadcrumbProps {
  className?: string
}

export function Breadcrumb({ className }: BreadcrumbProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [parentLabel, currentLabel] = useBreadcrumbLabels()

  const canGoBack = window.history.length > 1

  return (
    <div className={cn('flex items-center gap-2 text-sm', className)}>
      {canGoBack && (
        <button
          onClick={() => navigate(-1)}
          aria-label={t('common.back')}
          className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      )}
      <span className="text-slate-400">{parentLabel}</span>
      <span className="text-slate-300">/</span>
      <span className="font-medium text-slate-900">{currentLabel}</span>
    </div>
  )
}

/** Sticky breadcrumb bar visible only on mobile, sits below the mobile header. */
export function MobileBreadcrumbBar() {
  return (
    <div className="sticky top-14 z-[5] border-b border-slate-200 bg-slate-50 px-5 py-3 lg:hidden">
      <Breadcrumb />
    </div>
  )
}
