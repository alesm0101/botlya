import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/stores/auth'
import { Breadcrumb } from '@/components/layout/Breadcrumb'

export function DashboardPage() {
  const { t } = useTranslation()
  const { user } = useAuthStore()

  return (
    <div>
      {/* Mobile sticky breadcrumb */}
      <div className="sticky top-14 z-[5] border-b border-slate-200 bg-slate-50 px-5 py-3 lg:hidden">
        <Breadcrumb />
      </div>
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold text-slate-900">
          {t('dashboard.welcome')}
          {user?.first_name ? `, ${user.first_name}` : ''}
        </h1>
        <p className="mt-2 text-slate-500">{t('dashboard.emptyMessage')}</p>
      </div>
    </div>
  )
}
