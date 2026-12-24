import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { allItems } from '@/shared/config/navigation'
import { cn } from '@/shared/lib/utils'
import { useBreadcrumbStore } from '@/shared/stores/breadcrumb'

/**
 * Returns the labels to show in the breadcrumb for the current route.
 * - `[parent]` when the current route is a top-level item.
 * - `[parent, child]` when the current route is a sub-route under a parent item.
 * - Any `extraLabel` set via `useBreadcrumbStore` is appended as the last segment
 *   (used by detail pages to show the entity title, e.g. "Pages / Servicios").
 */
function useBreadcrumbLabels(): string[] {
  const { t } = useTranslation()
  const location = useLocation()
  const extraLabel = useBreadcrumbStore((s) => s.extraLabel)

  const baseSegments: string[] = (() => {
    if (location.pathname === '/') {
      return [t('nav.dashboard')]
    }

    for (const item of allItems) {
      if (item.children) {
        for (const child of item.children) {
          if (child.path === location.pathname && child.path !== item.path) {
            return [t(item.labelKey), t(child.labelKey)]
          }
        }
      }
      if (item.path !== '/' && location.pathname.startsWith(item.path)) {
        return [t(item.labelKey)]
      }
    }

    return [t('nav.dashboard')]
  })()

  return extraLabel ? [...baseSegments, extraLabel] : baseSegments
}

interface BreadcrumbProps {
  className?: string
}

export function Breadcrumb({ className }: BreadcrumbProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const segments = useBreadcrumbLabels()

  const canGoBack = window.history.length > 1

  return (
    <div className={cn('cmp-breadcrumb', 'flex items-center gap-2 text-sm', className)}>
      {canGoBack && (
        <button
          onClick={() => navigate(-1)}
          aria-label={t('common.back')}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
      )}
      {segments.map((segment, idx) => {
        const isLast = idx === segments.length - 1
        return (
          <span key={segment} className="flex items-center gap-2">
            {idx > 0 && <span className="text-slate-300">/</span>}
            <span className={isLast ? 'font-medium text-foreground' : 'text-muted-foreground'}>
              {segment}
            </span>
          </span>
        )
      })}
    </div>
  )
}

/** Sticky breadcrumb bar visible only on mobile, sits below the mobile header. */
export function MobileBreadcrumbBar() {
  return (
    <div className="cmp-mobile-breadcrumb-bar sticky top-14 z-[5] border-b border-border bg-background px-5 py-3 lg:hidden">
      <Breadcrumb />
    </div>
  )
}
