import { apiFetch } from './api'

export type TemplateEntityType = 'product' | 'category'
export type TemplateBlockType =
  | 'text'
  | 'image'
  | 'hero'
  | 'gallery'
  | 'product_info'
  | 'product_gallery'
  | 'product_list'

export interface PageTemplateBlock {
  id: number
  block_type: TemplateBlockType
  content: Record<string, unknown>
  image: string
  order: number
  created_at: string
  updated_at: string
}

export interface PageTemplate {
  id: number
  workspace: number
  name: string
  entity_type: TemplateEntityType
  active: boolean
  blocks: PageTemplateBlock[]
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface TemplateWritable {
  name: string
  entity_type: TemplateEntityType
  active?: boolean
}

export interface TemplateBlockWritable {
  block_type: TemplateBlockType
  content?: Record<string, unknown>
  order?: number
}

interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

// ----- Templates -----

export async function listTemplates(): Promise<PageTemplate[]> {
  const res = await apiFetch<Paginated<PageTemplate>>('/templates/')
  return res.results
}

export async function getTemplate(id: number): Promise<PageTemplate> {
  return apiFetch<PageTemplate>(`/templates/${id}/`)
}

export async function createTemplate(data: TemplateWritable): Promise<PageTemplate> {
  return apiFetch<PageTemplate>('/templates/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateTemplate(id: number, data: Partial<TemplateWritable>): Promise<PageTemplate> {
  return apiFetch<PageTemplate>(`/templates/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteTemplate(id: number): Promise<void> {
  await apiFetch<void>(`/templates/${id}/`, { method: 'DELETE' })
}

// ----- Template Blocks -----

export async function listTemplateBlocks(templateId: number): Promise<PageTemplateBlock[]> {
  return apiFetch<PageTemplateBlock[]>(`/templates/${templateId}/blocks/`)
}

export async function createTemplateBlock(
  templateId: number,
  data: TemplateBlockWritable,
  image?: File | null,
): Promise<PageTemplateBlock> {
  if (image instanceof File) {
    const fd = new FormData()
    fd.append('block_type', data.block_type)
    fd.append('content', JSON.stringify(data.content ?? {}))
    if (data.order !== undefined) fd.append('order', String(data.order))
    fd.append('image', image)
    return apiFetch<PageTemplateBlock>(`/templates/${templateId}/blocks/`, {
      method: 'POST',
      body: fd,
    })
  }
  return apiFetch<PageTemplateBlock>(`/templates/${templateId}/blocks/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateTemplateBlock(
  templateId: number,
  blockId: number,
  data: Partial<TemplateBlockWritable>,
  image?: File | null,
): Promise<PageTemplateBlock> {
  if (image instanceof File) {
    const fd = new FormData()
    if (data.block_type) fd.append('block_type', data.block_type)
    if (data.content !== undefined) fd.append('content', JSON.stringify(data.content))
    if (data.order !== undefined) fd.append('order', String(data.order))
    fd.append('image', image)
    return apiFetch<PageTemplateBlock>(`/templates/${templateId}/blocks/${blockId}/`, {
      method: 'PATCH',
      body: fd,
    })
  }
  return apiFetch<PageTemplateBlock>(`/templates/${templateId}/blocks/${blockId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteTemplateBlock(templateId: number, blockId: number): Promise<void> {
  await apiFetch<void>(`/templates/${templateId}/blocks/${blockId}/`, { method: 'DELETE' })
}

// ----- Preview -----

export interface TemplatePreview {
  entity_type: TemplateEntityType
  entity_id: number
  blocks: Array<{
    id: number
    block_type: TemplateBlockType
    content: Record<string, unknown>
    image: string
    order: number
  }>
}

export async function previewTemplate(templateId: number, entityId: number): Promise<TemplatePreview> {
  return apiFetch<TemplatePreview>(`/templates/${templateId}/preview/?entity_id=${entityId}`)
}

// ----- Template variables registry -----

export const PRODUCT_VARIABLES = [
  { key: '{{product.name}}', label: 'Product name' },
  { key: '{{product.slug}}', label: 'Product slug' },
  { key: '{{product.description}}', label: 'Product description' },
  { key: '{{product.price}}', label: 'Product price' },
  { key: '{{product.stock}}', label: 'Product stock' },
  { key: '{{product.cover_image}}', label: 'Cover image URL' },
  { key: '{{product.images}}', label: 'All image URLs' },
  { key: '{{product.category.name}}', label: 'Category name' },
  { key: '{{product.category.slug}}', label: 'Category slug' },
] as const

export const CATEGORY_VARIABLES = [
  { key: '{{category.name}}', label: 'Category name' },
  { key: '{{category.slug}}', label: 'Category slug' },
  { key: '{{category.products}}', label: 'Products in category' },
] as const

export function getVariablesForEntityType(entityType: TemplateEntityType) {
  return entityType === 'product' ? PRODUCT_VARIABLES : CATEGORY_VARIABLES
}
