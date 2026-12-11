import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router'
import { ArrowLeft, Clock } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { getPublicService, getPublicServiceTranslations, type PublicServiceDetail } from '@/lib/public-services'
import { spaAbsoluteUrl } from '@/lib/spaUrl'

interface TranslationLink {
  locale: string
  slug: string
}

/**
 * React 19 hoists nested `<title>`, `<meta>`, `<link>`, `<script>` tags into
 * the document head automatically — replaces the previous imperative
 * `document.createElement('meta')` + manual cleanup with native JSX.
 * See https://react.dev/reference/react-dom/components/title.
 */
function ServiceSeo({ service, translations, tenantSlug, workspaceSlug }: {
  service: PublicServiceDetail
  translations: TranslationLink[]
  tenantSlug: string
  workspaceSlug: string
}) {
  // JSON.stringify does NOT escape `<`, `>`, `&`, U+2028 or U+2029 — embedding
  // its raw output inside an HTML <script> body would let editor-controlled
  // fields (service.name / description) break out of the ld+json context
  // with a literal `</script><script>...</script>` payload. Escape the
  // dangerous code points BEFORE handing the string to dangerouslySetInnerHTML.
  // U+2028 / U+2029 are JS line terminators that would also corrupt the
  // surrounding parse if they leaked through into a JSON-embedded literal.
  const ldJson = JSON.stringify({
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
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

  return (
    <>
      <title>{service.name}</title>
      <meta name="description" content={service.description} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: ldJson }}
      />
      {translations.map((tr) => (
        <link
          key={tr.locale}
          rel="alternate"
          hrefLang={tr.locale}
          href={spaAbsoluteUrl(`/p/${tenantSlug}/${workspaceSlug}/${tr.locale}/services/${tr.slug}`)}
        />
      ))}
    </>
  )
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch loading state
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
      <div className="cmp-public-service-detail-page flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">
          {t('public.services.serviceNotFound', { defaultValue: 'Service not found.' })}
        </p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="cmp-public-service-detail-page mx-auto max-w-3xl px-4 py-12">
        <Skeleton className="mb-4 h-10 w-64" />
        <Skeleton className="mb-8 h-6 w-48" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    )
  }

  if (!service) return null

  return (
    <div className="cmp-public-service-detail-page mx-auto max-w-3xl px-4 py-12">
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

    </div>
  )
}
