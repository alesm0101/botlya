import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { Clock } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { listPublicServices, type PublicService } from '@/lib/public-services'

export function PublicServicesListPage() {
  const { t } = useTranslation()
  const { tenantSlug, workspaceSlug } = useParams<{
    tenantSlug: string
    workspaceSlug: string
  }>()
  const [services, setServices] = useState<PublicService[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!tenantSlug || !workspaceSlug) return
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch loading state
    setLoading(true)
    listPublicServices(tenantSlug, workspaceSlug)
      .then((data) => {
        if (!cancelled) setServices(data)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [tenantSlug, workspaceSlug])

  if (error) {
    return (
      <div className="cmp-public-services-list-page flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">
          {t('public.services.notFound', { defaultValue: 'Services not found.' })}
        </p>
      </div>
    )
  }

  return (
    <div className="cmp-public-services-list-page mx-auto max-w-5xl px-4 py-12">
      <h1 className="mb-8 text-3xl font-bold text-foreground">
        {t('public.services.title', { defaultValue: 'Our Services' })}
      </h1>

      {loading ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : services.length === 0 ? (
        <p className="text-muted-foreground">
          {t('public.services.empty', { defaultValue: 'No services available at this time.' })}
        </p>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => (
            <Link
              key={service.slug}
              to={`/p/${tenantSlug}/${workspaceSlug}/services/${service.slug}`}
              className="group"
            >
              <Card className="gap-0 overflow-hidden transition-shadow group-hover:shadow-lg">
                {service.hero_image ? (
                  <img
                    src={service.hero_image}
                    alt={service.name}
                    className="aspect-video w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-video items-center justify-center bg-muted">
                    <span className="text-4xl font-bold text-slate-200">
                      {service.name.charAt(0)}
                    </span>
                  </div>
                )}
                <div className="flex flex-col gap-2 p-5">
                  <h2 className="text-lg font-semibold text-foreground group-hover:text-indigo-600">
                    {service.name}
                  </h2>
                  {service.category_name && (
                    <span className="text-xs text-muted-foreground">{service.category_name}</span>
                  )}
                  {service.short_description && (
                    <p className="line-clamp-2 text-sm text-muted-foreground">
                      {service.short_description}
                    </p>
                  )}
                  <div className="mt-auto flex items-center justify-between pt-2">
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" />
                      {service.duration_minutes} min
                    </div>
                    {service.price && (
                      <span className="text-lg font-semibold text-foreground">
                        ${service.price}
                      </span>
                    )}
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
