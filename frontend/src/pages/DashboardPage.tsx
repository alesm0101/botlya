import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import {
  Calendar,
  FileText,
  Package,
  PenLine,
  Plus,
  type LucideIcon,
} from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getDashboardStats, type DashboardStats } from '@/lib/dashboard'

interface StatConfig {
  key: keyof DashboardStats
  labelKey: string
  icon: LucideIcon
  iconBg: string
  iconColor: string
}

const STATS: StatConfig[] = [
  {
    key: 'total_products',
    labelKey: 'dashboard.stats.totalProducts',
    icon: Package,
    iconBg: 'bg-indigo-50',
    iconColor: 'text-indigo-500',
  },
  {
    key: 'total_pages',
    labelKey: 'dashboard.stats.totalPages',
    icon: FileText,
    iconBg: 'bg-emerald-50',
    iconColor: 'text-emerald-500',
  },
  {
    key: 'published_posts',
    labelKey: 'dashboard.stats.publishedPosts',
    icon: PenLine,
    iconBg: 'bg-amber-50',
    iconColor: 'text-amber-500',
  },
  {
    key: 'upcoming_appointments',
    labelKey: 'dashboard.stats.upcomingAppointments',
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
  { labelKey: 'dashboard.quickActions.newPage', to: '/pages/new' },
  { labelKey: 'dashboard.quickActions.newPost', to: '/blog/posts/new' },
  { labelKey: 'dashboard.quickActions.newService', to: '/bookings/services/new' },
]

// Static sample activity — replace with real feed in a future ticket.
const ACTIVITY_DOTS = ['bg-indigo-500', 'bg-emerald-500', 'bg-amber-500', 'bg-sky-500']

export function DashboardPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)

  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getDashboardStats()
      .then(setStats)
      .catch(() => setStats(null))
      .finally(() => setLoading(false))
  }, [])

  const activityItems = [
    t('dashboard.recentActivity.items.0'),
    t('dashboard.recentActivity.items.1'),
    t('dashboard.recentActivity.items.2'),
    t('dashboard.recentActivity.items.3'),
  ]

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            {t('dashboard.welcomeBack', { name: user?.first_name ?? '' }).trim()}
          </h1>
          <p className="text-sm text-slate-500">{t('dashboard.welcomeSubtitle')}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {STATS.map((stat) => {
            const Icon = stat.icon
            return (
              <Card key={stat.key} className="gap-3 p-5">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-lg ${stat.iconBg}`}
                >
                  <Icon className={`h-5 w-5 ${stat.iconColor}`} />
                </div>
                {loading ? (
                  <Skeleton className="h-8 w-16" />
                ) : (
                  <span className="text-3xl font-semibold text-slate-900">
                    {stats?.[stat.key] ?? 0}
                  </span>
                )}
                <span className="text-sm text-slate-500">{t(stat.labelKey)}</span>
              </Card>
            )
          })}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
          <Card className="gap-4 p-6">
            <h2 className="text-base font-semibold text-slate-900">
              {t('dashboard.recentActivity.title')}
            </h2>
            <ul className="flex flex-col gap-3">
              {activityItems.map((item, idx) => (
                <li key={idx} className="flex items-center gap-3 text-sm text-slate-700">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${ACTIVITY_DOTS[idx]}`} />
                  <span className="flex-1">{item}</span>
                  <span className="text-xs text-slate-400">
                    {t(`dashboard.recentActivity.times.${idx}`)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="gap-3 p-6">
            <h2 className="text-base font-semibold text-slate-900">
              {t('dashboard.quickActions.title')}
            </h2>
            <div className="flex flex-col gap-2">
              {QUICK_ACTIONS.map((action, idx) => (
                <Button
                  key={action.to}
                  variant={idx === 0 ? 'default' : 'outline'}
                  className="w-full justify-center"
                  onClick={() => navigate(action.to)}
                >
                  <Plus className="h-4 w-4" />
                  {t(action.labelKey)}
                </Button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
