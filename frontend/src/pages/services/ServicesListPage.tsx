import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { listServices, type Service } from '@/lib/services'

function primaryName(service: Service, defaultLocale: string): string {
  const preferred = service.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? service.translations[0]?.name ?? ''
}

export function ServicesListPage() {
  const { t } = useTranslation()
  const [services, setServices] = useState<Service[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    listServices().then(setServices).finally(() => setLoading(false))
  }, [])

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="p-6 lg:p-8">
        <h1 className="text-2xl font-bold text-foreground">
          {t('services.title', { defaultValue: 'Services' })}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Services list (editor rebuilt for canonical + translations model — pending UI).
        </p>
        {loading ? (
          <p className="mt-4 text-muted-foreground">{t('common.loading', { defaultValue: 'Loading…' })}</p>
        ) : (
          <ul className="mt-4 divide-y divide-border border border-border rounded-md">
            {services.map((s) => (
              <li key={s.id} className="p-3 text-sm">
                <span className="font-medium text-foreground">{primaryName(s, 'es') || '(untitled)'}</span>{' '}
                <span className="text-muted-foreground">— {s.status}</span>
              </li>
            ))}
            {services.length === 0 && (
              <li className="p-3 text-sm text-muted-foreground">No services yet.</li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
