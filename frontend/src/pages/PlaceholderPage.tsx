import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { Breadcrumb } from '@/components/layout/Breadcrumb'

export function PlaceholderPage() {
  const { t } = useTranslation()
  const location = useLocation()

  const sectionName = location.pathname.split('/').filter(Boolean).join(' / ') || 'Home'

  return (
    <div>
      {/* Mobile sticky breadcrumb */}
      <div className="sticky top-14 z-[5] border-b border-slate-200 bg-slate-50 px-5 py-3 lg:hidden">
        <Breadcrumb />
      </div>
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold capitalize text-slate-900">{sectionName}</h1>
        <p className="mt-2 text-slate-500">{t('dashboard.emptyMessage')}</p>
      </div>
    </div>
  )
}
