import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Clock } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { BlockRenderer } from '@/components/blocks'
import type { Block } from '@/components/blocks'
import { getPublicService, getPublicServiceTranslations, type PublicServiceDetail } from '@/lib/public-services'

interface TranslationLink {
  locale: string
  slug: string
}

function ServiceSeo({ service, translations, tenantSlug, workspaceSlug }: {
  service: PublicServiceDetail
  translations: TranslationLink[]
  tenantSlug: string
  workspaceSlug: string
}) {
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
      inLanguage: service.locale,
      offers: service.price
        ? {
            '@type': 'Offer',
            price: service.price,
            priceCurrency: 'USD',
          }
        : undefined,
    })

    const hreflangLinks: HTMLLinkElement[] = []
    for (const tr of translations) {
      const link = document.createElement('link')
      link.rel = 'alternate'
      link.hreflang = tr.locale
      link.href = `/p/${tenantSlug}/${workspaceSlug}/${tr.locale}/services/${tr.slug}`
      document.head.appendChild(link)
      hreflangLinks.push(link)
    }

    return () => {
      document.title = prevTitle
      if (metaDesc) metaDesc.content = prevDesc
      ldJson?.remove()
      hreflangLinks.forEach((l) => l.remove())
    }
  }, [service, translations, tenantSlug, workspaceSlug])

  return null
}

export function PublicServiceDetailPage() {
  const { t } = useTranslation()
  const { tenantSlug, workspaceSlug, locale, slug } = useParams<{
    tenantSlug: string
    workspaceSlug: string
    locale?: string
    slug: string
  }>()
  const [service, setService] = useState<PublicServiceDetail | null>(null)
  const [translations, setTranslations] = useState<TranslationLink[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!tenantSlug || !workspaceSlug || !slug) return
    let cancelled = false
    setLoading(true)
    getPublicService(tenantSlug, workspaceSlug, slug, locale)
      .then((data) => {
        if (!cancelled) setService(data)
        return getPublicServiceTranslations(tenantSlug, workspaceSlug, slug)
      })
      .then((trs) => {
        if (!cancelled) setTranslations(trs)
      })
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [tenantSlug, workspaceSlug, locale, slug])

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">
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
      <ServiceSeo
        service={service}
        translations={translations}
        tenantSlug={tenantSlug!}
        workspaceSlug={workspaceSlug!}
      />

      <Link
        to={`/p/${tenantSlug}/${workspaceSlug}/services`}
        className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('public.services.backToList', { defaultValue: 'All services' })}
      </Link>

      <header className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">{service.name}</h1>
        <div className="mt-2 flex items-center gap-4">
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <Clock className="h-4 w-4" />
            {service.duration_minutes} min
          </div>
          {service.category_name && (
            <span className="text-sm text-muted-foreground">{service.category_name}</span>
          )}
          {service.price && (
            <span className="text-xl font-bold text-foreground">${service.price}</span>
          )}
        </div>
        {service.description && (
          <p className="mt-4 text-muted-foreground">{service.description}</p>
        )}
      </header>

      {service.blocks.length > 0 && (
        <BlockRenderer blocks={service.blocks as Block[]} />
      )}
    </div>
  )
}
