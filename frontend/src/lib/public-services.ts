import { apiFetch } from './api'
import type { ServiceBlock } from './services'

export interface PublicService {
  id: number
  name: string
  slug: string
  description: string
  price: string | null
  duration_minutes: number
  hero_image: string
  category: number | null
  category_name: string | null
}

export interface PublicServiceDetail extends PublicService {
  buffer_minutes: number
  capacity: number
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
): Promise<PublicServiceDetail> {
  return apiFetch<PublicServiceDetail>(
    `/public/${tenantSlug}/${workspaceSlug}/services/${slug}/`,
  )
}
