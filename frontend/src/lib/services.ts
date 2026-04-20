import { apiFetch } from './api'

export type ServiceStatus = 'draft' | 'active' | 'archived'
export type PriceType = 'fixed' | 'from' | 'free' | 'range'

export interface ServiceCategory {
  id: number
  workspace: number
  name: string
  slug: string
  created_at: string
  updated_at: string
}

export interface Service {
  id: number
  workspace: number
  category: number | null
  name: string
  slug: string
  subtitle: string
  description: string
  short_description: string
  price: string | null
  price_max: string | null
  price_type: PriceType | ''
  duration_minutes: number | null
  buffer_minutes: number | null
  capacity: number | null
  status: ServiceStatus
  locale: string
  translation_group: string
  auto_confirm: boolean
  hero_image: string
  availabilities: unknown[]
  landing_page_id: number | null
  created_at: string
  updated_at: string
}

export interface ServiceWritable {
  name: string
  slug?: string
  subtitle?: string
  description?: string
  short_description?: string
  price?: string | null
  price_max?: string | null
  price_type?: PriceType | ''
  duration_minutes?: number | null
  buffer_minutes?: number | null
  capacity?: number | null
  status?: ServiceStatus
  auto_confirm?: boolean
  category?: number | null
  locale?: string
  translation_group?: string
}

interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

// ----- Categories -----

export async function listServiceCategories(): Promise<ServiceCategory[]> {
  return apiFetch<ServiceCategory[]>('/services/categories/')
}

export async function createServiceCategory(data: { name: string; slug?: string } | string): Promise<ServiceCategory> {
  const body = typeof data === 'string' ? { name: data } : data
  return apiFetch<ServiceCategory>('/services/categories/', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function deleteServiceCategory(id: number): Promise<void> {
  await apiFetch<void>(`/services/categories/${id}/`, { method: 'DELETE' })
}

export async function updateServiceCategory(
  id: number,
  data: { name: string; slug?: string },
): Promise<ServiceCategory> {
  return apiFetch<ServiceCategory>(`/services/categories/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

// ----- Services -----

export async function listServices(locale?: string): Promise<Service[]> {
  const params = locale ? `?locale=${locale}` : ''
  const res = await apiFetch<Paginated<Service>>(`/services/${params}`)
  return res.results
}

export async function getService(id: number): Promise<Service> {
  return apiFetch<Service>(`/services/${id}/`)
}

export async function getServiceTranslations(id: number): Promise<{ id: number; locale: string; name: string; slug: string }[]> {
  return apiFetch(`/services/${id}/translations/`)
}

export async function translateService(
  id: number,
  locale: string,
  skipTranslation = false,
): Promise<Service> {
  return apiFetch<Service>(`/services/${id}/translate/`, {
    method: 'POST',
    body: JSON.stringify({ locale, skip_translation: skipTranslation }),
  })
}

export async function createService(data: ServiceWritable): Promise<Service> {
  return apiFetch<Service>('/services/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateService(
  id: number,
  data: Partial<ServiceWritable>,
): Promise<Service> {
  return apiFetch<Service>(`/services/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteService(id: number): Promise<void> {
  await apiFetch<void>(`/services/${id}/`, { method: 'DELETE' })
}
