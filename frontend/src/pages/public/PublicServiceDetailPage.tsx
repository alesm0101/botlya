import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Clock } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { BlockRenderer } from '@/components/blocks'
import type { Block } from '@/components/blocks'
import { getPublicService, type PublicServiceDetail } from '@/lib/public-services'

function ServiceSeo({ service }: { service: PublicServiceDetail }) {
  useEffect(() => {
    const prevTitle = document.title
    document.title = service.meta_title || service.name

    let metaDesc = document.querySelector('meta[name="description"]') as HTMLMetaElement | null
    const prevDesc = metaDesc?.content ?? ''
    if (!metaDesc) {
      metaDesc = document.createElement('meta')
      metaDesc.name = 'description'
      document.head.appendChild(metaDesc)
    }
    metaDesc.content = service.meta_description || service.description

    let ldJson = document.querySelector('#service-ld-json') as HTMLScriptElement | null
    if (!ldJson) {
      ldJson = document.createElement('script')
      ldJson.id = 'service-ld-json'
      ldJson.type = 'application/ld+json'
      document.head.appendChild(ldJson)
    }
    ldJson.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: service.name,
      description: service.description || undefined,
      offers: service.price
        ? {
            '@type': 'Offer',
            price: service.price,
            priceCurrency: 'USD',
          }
        : undefined,
    })

    return () => {
      document.title = prevTitle
      if (metaDesc) metaDesc.content = prevDesc
      ldJson?.remove()
    }
  }, [service])

  return null
}

export function PublicServiceDetailPage() {
  const { t } = useTranslation()
  const { tenantSlug, workspaceSlug, slug } = useParams<{
    tenantSlug: string
    workspaceSlug: string
    slug: string
  }>()
  const [service, setService] = useState<PublicServiceDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!tenantSlug || !workspaceSlug || !slug) return
    let cancelled = false
    setLoading(true)
    getPublicService(tenantSlug, workspaceSlug, slug)
      .then((data) => {
        if (!cancelled) setService(data)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [tenantSlug, workspaceSlug, slug])

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-slate-500">
          {t('public.services.serviceNotFound', { defaultValue: 'Service not found.' })}
        </p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <Skeleton className="mb-4 h-10 w-64" />
        <Skeleton className="mb-8 h-6 w-48" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    )
  }

  if (!service) return null

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <ServiceSeo service={service} />

      <Link
        to={`/p/${tenantSlug}/${workspaceSlug}/services`}
        className="mb-6 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('public.services.backToList', { defaultValue: 'All services' })}
      </Link>

      <header className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900">{service.name}</h1>
        <div className="mt-2 flex items-center gap-4">
          <div className="flex items-center gap-1 text-sm text-slate-500">
            <Clock className="h-4 w-4" />
            {service.duration_minutes} min
          </div>
          {service.category_name && (
            <span className="text-sm text-slate-500">{service.category_name}</span>
          )}
          {service.price && (
            <span className="text-xl font-bold text-slate-900">${service.price}</span>
          )}
        </div>
        {service.description && (
          <p className="mt-4 text-slate-600">{service.description}</p>
        )}
      </header>

      {service.blocks.length > 0 && (
        <BlockRenderer blocks={service.blocks as Block[]} />
      )}
    </div>
  )
}
