import { apiFetch } from './api'
import type { PriceType, ServiceBlock } from './services'

export interface PublicService {
  id: number
  name: string
  slug: string
  subtitle: string
  short_description: string
  price: string | null
  price_max: string | null
  price_type: PriceType | ''
  duration_minutes: number | null
  hero_image: string
  category: number | null
  category_name: string | null
}

export interface PublicServiceDetail extends PublicService {
  description: string
  buffer_minutes: number | null
  capacity: number | null
  locale: string
  meta_title: string
  meta_description: string
  blocks: ServiceBlock[]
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
