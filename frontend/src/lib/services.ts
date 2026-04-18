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

export interface ServiceBlock {
  id: number
  block_type: string
  content: Record<string, unknown>
  image: string
  order: number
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
  meta_title: string
  meta_description: string
  availabilities: unknown[]
  blocks: ServiceBlock[]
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
  meta_title?: string
  meta_description?: string
}

export interface ServiceBlockWritable {
  block_type: string
  content?: Record<string, unknown>
  order?: number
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

export async function createServiceCategory(name: string): Promise<ServiceCategory> {
  return apiFetch<ServiceCategory>('/services/categories/', {
    method: 'POST',
    body: JSON.stringify({ name }),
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

// ----- Blocks -----

export async function listServiceBlocks(serviceId: number): Promise<ServiceBlock[]> {
  return apiFetch<ServiceBlock[]>(`/services/${serviceId}/blocks/`)
}

function buildBlockBody(data: ServiceBlockWritable, image?: File | null): BodyInit {
  if (image instanceof File) {
    const fd = new FormData()
    fd.append('block_type', data.block_type)
    fd.append('content', JSON.stringify(data.content ?? {}))
    if (data.order !== undefined) fd.append('order', String(data.order))
    fd.append('image', image)
    return fd
  }
  return JSON.stringify({
    block_type: data.block_type,
    content: data.content ?? {},
    order: data.order ?? 0,
  })
}

export async function createServiceBlock(
  serviceId: number,
  data: ServiceBlockWritable,
  image?: File | null,
): Promise<ServiceBlock> {
  return apiFetch<ServiceBlock>(`/services/${serviceId}/blocks/`, {
    method: 'POST',
    body: buildBlockBody(data, image),
  })
}

export async function updateServiceBlock(
  serviceId: number,
  blockId: number,
  data: Partial<ServiceBlockWritable>,
  image?: File | null,
): Promise<ServiceBlock> {
  if (image instanceof File) {
    const fd = new FormData()
    if (data.block_type) fd.append('block_type', data.block_type)
    if (data.content !== undefined) fd.append('content', JSON.stringify(data.content))
    if (data.order !== undefined) fd.append('order', String(data.order))
    fd.append('image', image)
    return apiFetch<ServiceBlock>(`/services/${serviceId}/blocks/${blockId}/`, {
      method: 'PATCH',
      body: fd,
    })
  }
  return apiFetch<ServiceBlock>(`/services/${serviceId}/blocks/${blockId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteServiceBlock(
  serviceId: number,
  blockId: number,
): Promise<void> {
  await apiFetch<void>(`/services/${serviceId}/blocks/${blockId}/`, { method: 'DELETE' })
}
