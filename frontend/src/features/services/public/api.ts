import { apiFetch } from '@/shared/api/client'
import type { PriceType } from '@/shared/api/services'

export interface PublicService {
  name: string
  slug: string
  subtitle: string
  short_description: string
  price: string | null
  price_max: string | null
  price_type: PriceType | ''
  duration_minutes: number | null
  hero_image: string
  category_slug: string | null
  category_name: string | null
}

export interface PublicServiceDetail extends PublicService {
  description: string
  buffer_minutes: number | null
  capacity: number | null
  locale: string
  landing_page_slug: string | null
  translations: { locale: string; slug: string }[]
}

export async function listPublicServices(
  tenantSlug: string,
  workspaceSlug: string,
): Promise<PublicService[]> {
  return apiFetch<PublicService[]>(
    `/public/${tenantSlug}/${workspaceSlug}/services/`,
  )
}

export async function getPublicService(
  tenantSlug: string,
  workspaceSlug: string,
  slug: string,
  locale?: string,
): Promise<PublicServiceDetail> {
  const localeSegment = locale ? `${locale}/` : ''
  return apiFetch<PublicServiceDetail>(
    `/public/${tenantSlug}/${workspaceSlug}/${localeSegment}services/${slug}/`,
  )
}

export async function getPublicServiceTranslations(
  tenantSlug: string,
  workspaceSlug: string,
  slug: string,
): Promise<{ locale: string; slug: string }[]> {
  return apiFetch(`/public/${tenantSlug}/${workspaceSlug}/services/${slug}/translations/`)
}
