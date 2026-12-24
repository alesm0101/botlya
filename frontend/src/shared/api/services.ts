import { apiFetch } from './client'

type ServiceStatus = 'draft' | 'active' | 'archived'
export type PriceType = 'fixed' | 'from' | 'free' | 'range'
type TranslationStatus = 'draft' | 'published' | 'stale'

export interface ServiceTranslation {
  id: string
  locale: string
  slug: string
  name: string
  subtitle: string
  description: string
  short_description: string
  translation_status: TranslationStatus
  created_at: string
  updated_at: string
}

export interface ServiceCategoryTranslation {
  id: string
  locale: string
  slug: string
  name: string
  created_at: string
  updated_at: string
}

export interface ServiceCategory {
  id: string
  workspace: string
  order: number
  translations: ServiceCategoryTranslation[]
  created_at: string
  updated_at: string
}

interface Availability {
  id: string
  day_of_week: number
  start_time: string
  end_time: string
  created_at: string
  updated_at: string
}

export interface Service {
  id: string
  workspace: string
  category: string | null
  price: string | null
  price_max: string | null
  price_type: PriceType | ''
  duration_minutes: number | null
  buffer_minutes: number | null
  capacity: number | null
  status: ServiceStatus
  auto_confirm: boolean
  hero_image: string
  is_featured: boolean
  order: number
  translations: ServiceTranslation[]
  availabilities: Availability[]
  landing_page_id: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface ServiceWritable {
  category?: string | null
  price?: string | null
  price_max?: string | null
  price_type?: PriceType | ''
  duration_minutes?: number | null
  buffer_minutes?: number | null
  capacity?: number | null
  status?: ServiceStatus
  auto_confirm?: boolean
  is_featured?: boolean
  order?: number
}

export interface ServiceTranslationWritable {
  locale: string
  slug?: string
  name: string
  subtitle?: string
  description?: string
  short_description?: string
  translation_status?: TranslationStatus
}

export interface ServiceCategoryTranslationWritable {
  locale: string
  slug?: string
  name: string
}

interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

// ----- Services -----

export async function listServices(): Promise<Service[]> {
  const res = await apiFetch<Paginated<Service>>('/services/')
  return res.results
}

export async function getService(id: string): Promise<Service> {
  return apiFetch<Service>(`/services/${id}/`)
}

export async function createService(data: ServiceWritable): Promise<Service> {
  return apiFetch<Service>('/services/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateService(id: string, data: Partial<ServiceWritable>): Promise<Service> {
  return apiFetch<Service>(`/services/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteService(id: string): Promise<void> {
  await apiFetch<void>(`/services/${id}/`, { method: 'DELETE' })
}

export async function listServicesTrash(): Promise<Service[]> {
  return apiFetch<Service[]>('/services/trash/')
}

/** Throws a 409 slug_conflict error when a translation slug was reused by
 *  live content while in the trash — retry with override=true to restore
 *  with auto-suffixed slugs (see lib/lifecycle.ts). */
export async function restoreService(id: string, override = false): Promise<Service> {
  return apiFetch<Service>(`/services/${id}/restore/`, {
    method: 'POST',
    body: JSON.stringify({ override }),
  })
}

export async function permanentlyDeleteService(id: string): Promise<void> {
  await apiFetch<void>(`/services/${id}/permanent/`, { method: 'DELETE' })
}

// ----- Service translations -----

export async function createServiceTranslation(
  serviceId: string,
  data: ServiceTranslationWritable,
): Promise<ServiceTranslation> {
  return apiFetch<ServiceTranslation>(`/services/${serviceId}/translations/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateServiceTranslation(
  serviceId: string,
  locale: string,
  data: Partial<ServiceTranslationWritable>,
): Promise<ServiceTranslation> {
  return apiFetch<ServiceTranslation>(`/services/${serviceId}/translations/${locale}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function translateService(
  serviceId: string, locale: string, skipTranslation = false,
): Promise<ServiceTranslation> {
  return apiFetch<ServiceTranslation>(`/services/${serviceId}/translate/`, {
    method: 'POST',
    body: JSON.stringify({ locale, skip_translation: skipTranslation }),
  })
}

/** Soft delete — recoverable via the translations trash + restore. */
export async function deleteServiceTranslation(
  serviceId: string,
  locale: string,
): Promise<void> {
  await apiFetch<void>(`/services/${serviceId}/translations/${locale}/`, {
    method: 'DELETE',
  })
}

export async function listServiceTranslationsTrash(
  serviceId: string,
): Promise<ServiceTranslation[]> {
  return apiFetch<ServiceTranslation[]>(`/services/${serviceId}/translations/trash/`)
}

/** Throws a 409 RestoreConflictError (slug_conflict / locale_conflict) when
 *  the slug or locale was reused after the delete — see lib/lifecycle.ts. */
export async function restoreServiceTranslation(
  serviceId: string,
  locale: string,
  override = false,
): Promise<ServiceTranslation> {
  return apiFetch<ServiceTranslation>(
    `/services/${serviceId}/translations/${locale}/restore/`,
    { method: 'POST', body: JSON.stringify({ override }) },
  )
}

// ----- Service categories -----

export async function listServiceCategories(): Promise<ServiceCategory[]> {
  return apiFetch<ServiceCategory[]>('/services/categories/')
}

export async function getServiceCategory(id: string): Promise<ServiceCategory> {
  return apiFetch<ServiceCategory>(`/services/categories/${id}/`)
}

export async function createServiceCategory(): Promise<ServiceCategory> {
  return apiFetch<ServiceCategory>('/services/categories/', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export async function deleteServiceCategory(id: string): Promise<void> {
  await apiFetch<void>(`/services/categories/${id}/`, { method: 'DELETE' })
}

export async function updateServiceCategory(
  id: string,
  data: Partial<Pick<ServiceCategory, 'order'>>,
): Promise<ServiceCategory> {
  return apiFetch<ServiceCategory>(`/services/categories/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function createServiceCategoryTranslation(
  categoryId: string,
  data: ServiceCategoryTranslationWritable,
): Promise<ServiceCategoryTranslation> {
  return apiFetch<ServiceCategoryTranslation>(
    `/services/categories/${categoryId}/translations/`,
    { method: 'POST', body: JSON.stringify(data) },
  )
}

export async function updateServiceCategoryTranslation(
  categoryId: string, locale: string,
  data: Partial<ServiceCategoryTranslationWritable>,
): Promise<ServiceCategoryTranslation> {
  return apiFetch<ServiceCategoryTranslation>(
    `/services/categories/${categoryId}/translations/${locale}/`,
    { method: 'PATCH', body: JSON.stringify(data) },
  )
}

export async function translateServiceCategory(
  categoryId: string, locale: string, skipTranslation = false,
): Promise<ServiceCategoryTranslation> {
  return apiFetch<ServiceCategoryTranslation>(`/services/categories/${categoryId}/translate/`, {
    method: 'POST',
    body: JSON.stringify({ locale, skip_translation: skipTranslation }),
  })
}

