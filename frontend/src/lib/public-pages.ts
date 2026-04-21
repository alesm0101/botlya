import { apiFetch } from './api'

export type PublicBlockType =
  | 'text'
  | 'image'
  | 'hero'
  | 'gallery'
  | 'highlights'
  | 'faq'
  | 'testimonials'
  | 'cta'
  | 'booking'
  | 'service_list'
  | 'service_detail'

export interface PublicBlock {
  block_type: PublicBlockType
  content: Record<string, unknown>
  image: string
  order: number
}

export interface PublicPage {
  type: 'page' | 'service'
  title: string
  slug: string
  subtitle: string
  short_description: string
  locale: string
  parent_slug: string | null
}

export interface PublicPageDetail extends PublicPage {
  description: string
  meta_title: string
  meta_description: string
  linked_service_slug: string | null
  blocks: PublicBlock[]
  translations: { locale: string; slug: string }[]
  fallback_locales: Record<string, string>
}

export async function listPublicPages(
  tenantSlug: string,
  workspaceSlug: string,
  locale?: string,
): Promise<PublicPage[]> {
  const localeSegment = locale ? `${locale}/` : ''
  return apiFetch<PublicPage[]>(
    `/public/${tenantSlug}/${workspaceSlug}/${localeSegment}pages/`,
  )
}

export async function getPublicPage(
  tenantSlug: string,
  workspaceSlug: string,
  slug: string,
  locale?: string,
): Promise<PublicPageDetail> {
  const localeSegment = locale ? `${locale}/` : ''
  return apiFetch<PublicPageDetail>(
    `/public/${tenantSlug}/${workspaceSlug}/${localeSegment}pages/${slug}/`,
  )
}

export async function getPublicPageTranslations(
  tenantSlug: string,
  workspaceSlug: string,
  slug: string,
): Promise<{ locale: string; slug: string }[]> {
  return apiFetch(`/public/${tenantSlug}/${workspaceSlug}/pages/${slug}/translations/`)
}
