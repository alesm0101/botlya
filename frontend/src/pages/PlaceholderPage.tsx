import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'

export function PlaceholderPage() {
  const { t } = useTranslation()
  const location = useLocation()

  const sectionName = location.pathname.split('/').filter(Boolean).join(' / ') || 'Home'

  return (
    <div className="cmp-placeholder-page">
      <MobileBreadcrumbBar />
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold capitalize text-foreground">{sectionName}</h1>
        <p className="mt-2 text-muted-foreground">{t('dashboard.emptyMessage')}</p>
      </div>
    </div>
  )
}
