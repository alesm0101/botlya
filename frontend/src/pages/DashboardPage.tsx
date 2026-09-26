import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import {
  Calendar,
  FileText,
  Package,
  PenLine,
  Plus,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { Card } from '@/components/ui/card'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  getDashboardStats,
  type ActivityType,
  type DashboardStats,
} from '@/lib/dashboard'

type StatKey = 'products' | 'pages' | 'posts' | 'services' | 'appointments'

interface StatConfig {
  key: StatKey
  labelKey: string
  pillKey: string
  draftKey: string
  icon: LucideIcon
  iconBg: string
  iconColor: string
}

const STATS: StatConfig[] = [
  {
    key: 'products',
    labelKey: 'dashboard.stats.products',
    pillKey: 'dashboard.stats.pills.active',
    draftKey: 'dashboard.stats.drafts.inactive',
    icon: Package,
    iconBg: 'bg-indigo-50',
    iconColor: 'text-indigo-500',
  },
  {
    key: 'pages',
    labelKey: 'dashboard.stats.pages',
    pillKey: 'dashboard.stats.pills.active',
    draftKey: 'dashboard.stats.drafts.inactive',
    icon: FileText,
    iconBg: 'bg-emerald-50',
    iconColor: 'text-emerald-500',
  },
  {
    key: 'posts',
    labelKey: 'dashboard.stats.posts',
    pillKey: 'dashboard.stats.pills.published',
    draftKey: 'dashboard.stats.drafts.draft',
    icon: PenLine,
    iconBg: 'bg-amber-50',
    iconColor: 'text-amber-500',
  },
  {
    key: 'services',
    labelKey: 'dashboard.stats.services',
    pillKey: 'dashboard.stats.pills.active',
    draftKey: 'dashboard.stats.drafts.draft',
    icon: Sparkles,
    iconBg: 'bg-fuchsia-50',
    iconColor: 'text-fuchsia-500',
  },
  {
    key: 'appointments',
    labelKey: 'dashboard.stats.appointments',
    pillKey: 'dashboard.stats.pills.upcoming',
    draftKey: 'dashboard.stats.drafts.pending',
    icon: Calendar,
    iconBg: 'bg-sky-50',
    iconColor: 'text-sky-500',
  },
]

interface QuickAction {
  labelKey: string
  to: string
}

const QUICK_ACTIONS: QuickAction[] = [
  { labelKey: 'dashboard.quickActions.newProduct', to: '/products/new' },
  { labelKey: 'dashboard.quickActions.newPage', to: '/pages?new=1' },
  { labelKey: 'dashboard.quickActions.newService', to: '/services?new=1' },
]

const ACTIVITY_DOT: Record<ActivityType, string> = {
  page: 'bg-emerald-500',
  product: 'bg-indigo-500',
  post: 'bg-amber-500',
  service: 'bg-fuchsia-500',
  appointment: 'bg-sky-500',
}

function formatRelative(iso: string, t: (k: string, o?: Record<string, unknown>) => string) {
  const diff = Date.now() - new Date(iso).getTime()
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return t('dashboard.recentActivity.justNow')
  if (minutes < 60) return t('dashboard.recentActivity.minutesAgo', { n: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('dashboard.recentActivity.hoursAgo', { n: hours })
  const days = Math.floor(hours / 24)
  return t('dashboard.recentActivity.daysAgo', { n: days })
}

export function DashboardPage() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)

  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch loading state
    setLoading(true)
    getDashboardStats()
      .then((data) => {
        if (!cancelled) setStats(data)
      })
      .catch(() => {
        if (!cancelled) setStats(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeWorkspaceId])

  const activity = stats?.recent_activity ?? []

  return (
    <div className="cmp-dashboard-page">
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            {t('dashboard.welcomeBack', { name: user?.first_name ?? '' }).trim()}
          </h1>
          <p className="text-sm text-muted-foreground">{t('dashboard.welcomeSubtitle')}</p>
        </div>

        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}
        >
          {STATS.map((stat) => {
            const Icon = stat.icon
            const entry = stats?.[stat.key]
            return (
              <Card key={stat.key} className="gap-2 p-5">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${stat.iconBg}`}
                  >
                    <Icon className={`h-5 w-5 ${stat.iconColor}`} />
                  </div>
                  <span className="text-sm font-medium text-foreground">{t(stat.labelKey)}</span>
                </div>
                {loading ? (
                  <Skeleton className="mt-2 h-8 w-16" />
                ) : (
                  <div className="mt-1 flex items-center gap-2">
                    <span className="text-3xl font-semibold text-foreground">
                      {entry?.published ?? 0}
                    </span>
                    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      {t(stat.pillKey)}
                    </span>
                  </div>
                )}
                <div className="my-1 border-t border-border" />
                {loading ? (
                  <Skeleton className="h-3 w-24" />
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {t(stat.draftKey, { count: entry?.draft ?? 0 })}
                  </span>
                )}
              </Card>
            )
          })}
        </div>

        <div
          className={
            editAllowed
              ? 'grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]'
              : 'grid grid-cols-1 gap-4'
          }
        >
          <Card className="gap-4 p-6">
            <h2 className="text-base font-semibold text-foreground">
              {t('dashboard.recentActivity.title')}
            </h2>
            {loading ? (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ) : activity.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('dashboard.recentActivity.empty')}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {activity.map((item) => (
                  <li
                    key={`${item.type}-${item.created_at}-${item.title}`}
                    className="flex items-center gap-3 text-sm text-foreground"
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${ACTIVITY_DOT[item.type]}`} />
                    <span className="flex-1 truncate">
                      {t(`dashboard.recentActivity.lines.${item.type}`, { title: item.title })}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatRelative(item.created_at, t)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {editAllowed && (
            <Card className="gap-3 p-6">
              <h2 className="text-base font-semibold text-foreground">
                {t('dashboard.quickActions.title')}
              </h2>
              <div className="flex flex-col gap-2">
                {QUICK_ACTIONS.map((action, idx) => (
                  <Link
                    key={action.to}
                    to={action.to}
                    className={buttonVariants({
                      variant: idx === 0 ? 'default' : 'outline',
                      className: 'w-full justify-center',
                    })}
                  >
                    <Plus className="h-4 w-4" />
                    {t(action.labelKey)}
                  </Link>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
