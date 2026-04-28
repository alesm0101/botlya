import { apiFetch } from './api'

export type BlockType =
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

export type Status = 'draft' | 'active' | 'archived'
export type PageType = 'page' | 'service'
export type TranslationStatus = 'draft' | 'published' | 'stale'

export interface PageTranslation {
  id: string
  locale: string
  slug: string
  title: string
  subtitle: string
  description: string
  short_description: string
  meta_title: string
  meta_description: string
  translation_status: TranslationStatus
  created_at: string
  updated_at: string
}

export interface PageBlockTranslation {
  id: string
  locale: string
  content: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface PageBlock {
  id: string
  block_type: BlockType
  image: string
  order: number
  disabled_locales: string[]
  translations: PageBlockTranslation[]
  created_at: string
  updated_at: string
}

export interface Page {
  id: string
  workspace: string
  type: PageType
  linked_service: string | null
  parent: string | null
  order: number
  status: Status
  translations: PageTranslation[]
  blocks: PageBlock[]
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface PageWritable {
  type?: PageType
  linked_service?: string | null
  parent?: string | null
  order?: number
  status?: Status
}

export interface PageTranslationWritable {
  locale: string
  slug?: string
  title: string
  subtitle?: string
  description?: string
  short_description?: string
  meta_title?: string
  meta_description?: string
  translation_status?: TranslationStatus
}

export interface PageBlockWritable {
  block_type: BlockType
  order?: number
  disabled_locales?: string[]
}

export interface PageBlockTranslationWritable {
  locale: string
  content: Record<string, unknown>
}

interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

// ----- Pages -----

export async function listPages(): Promise<Page[]> {
  const res = await apiFetch<Paginated<Page>>('/pages/')
  return res.results
}

export async function getPage(id: string): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/`)
}

export async function createPage(data: PageWritable): Promise<Page> {
  return apiFetch<Page>('/pages/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updatePage(id: string, data: Partial<PageWritable>): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deletePage(id: string): Promise<void> {
  await apiFetch<void>(`/pages/${id}/`, { method: 'DELETE' })
}

export async function restorePage(id: string): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/restore/`, { method: 'POST' })
}

export async function listPagesTrash(): Promise<Page[]> {
  return apiFetch<Page[]>('/pages/trash/')
}

export async function permanentlyDeletePage(id: string): Promise<void> {
  await apiFetch<void>(`/pages/${id}/permanent/`, { method: 'DELETE' })
}

export async function restorePageTranslation(
  pageId: string, locale: string,
): Promise<PageTranslation> {
  return apiFetch<PageTranslation>(
    `/pages/${pageId}/translations/${locale}/restore/`,
    { method: 'POST' },
  )
}

// ----- Page translations -----

export async function listPageTranslations(pageId: string): Promise<PageTranslation[]> {
  return apiFetch<PageTranslation[]>(`/pages/${pageId}/translations/`)
}

export async function createPageTranslation(
  pageId: string,
  data: PageTranslationWritable,
): Promise<PageTranslation> {
  return apiFetch<PageTranslation>(`/pages/${pageId}/translations/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updatePageTranslation(
  pageId: string,
  locale: string,
  data: Partial<PageTranslationWritable>,
): Promise<PageTranslation> {
  return apiFetch<PageTranslation>(`/pages/${pageId}/translations/${locale}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deletePageTranslation(pageId: string, locale: string): Promise<void> {
  await apiFetch<void>(`/pages/${pageId}/translations/${locale}/`, { method: 'DELETE' })
}

export async function translatePage(
  pageId: string,
  locale: string,
  skipTranslation = false,
): Promise<PageTranslation> {
  return apiFetch<PageTranslation>(`/pages/${pageId}/translate/`, {
    method: 'POST',
    body: JSON.stringify({ locale, skip_translation: skipTranslation }),
  })
}

// ----- Blocks -----

export async function listBlocks(pageId: string): Promise<PageBlock[]> {
  return apiFetch<PageBlock[]>(`/pages/${pageId}/blocks/`)
}

export async function createBlock(
  pageId: string,
  data: PageBlockWritable,
  image?: File | null,
): Promise<PageBlock> {
  if (image instanceof File) {
    const fd = new FormData()
    fd.append('block_type', data.block_type)
    if (data.order !== undefined) fd.append('order', String(data.order))
    if (data.disabled_locales) fd.append('disabled_locales', JSON.stringify(data.disabled_locales))
    fd.append('image', image)
    return apiFetch<PageBlock>(`/pages/${pageId}/blocks/`, { method: 'POST', body: fd })
  }
  return apiFetch<PageBlock>(`/pages/${pageId}/blocks/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateBlock(
  pageId: string,
  blockId: string,
  data: Partial<PageBlockWritable>,
  image?: File | null,
): Promise<PageBlock> {
  if (image instanceof File) {
    const fd = new FormData()
    if (data.block_type) fd.append('block_type', data.block_type)
    if (data.order !== undefined) fd.append('order', String(data.order))
    if (data.disabled_locales) fd.append('disabled_locales', JSON.stringify(data.disabled_locales))
    fd.append('image', image)
    return apiFetch<PageBlock>(`/pages/${pageId}/blocks/${blockId}/`, { method: 'PATCH', body: fd })
  }
  return apiFetch<PageBlock>(`/pages/${pageId}/blocks/${blockId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteBlock(pageId: string, blockId: string): Promise<void> {
  await apiFetch<void>(`/pages/${pageId}/blocks/${blockId}/`, { method: 'DELETE' })
}

// ----- Block translations -----

export async function listBlockTranslations(
  pageId: string, blockId: string,
): Promise<PageBlockTranslation[]> {
  return apiFetch<PageBlockTranslation[]>(`/pages/${pageId}/blocks/${blockId}/translations/`)
}

export async function createBlockTranslation(
  pageId: string, blockId: string, data: PageBlockTranslationWritable,
): Promise<PageBlockTranslation> {
  return apiFetch<PageBlockTranslation>(`/pages/${pageId}/blocks/${blockId}/translations/`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateBlockTranslation(
  pageId: string, blockId: string, locale: string,
  data: Partial<PageBlockTranslationWritable>,
): Promise<PageBlockTranslation> {
  return apiFetch<PageBlockTranslation>(
    `/pages/${pageId}/blocks/${blockId}/translations/${locale}/`,
    { method: 'PATCH', body: JSON.stringify(data) },
  )
}

export async function deleteBlockTranslation(
  pageId: string, blockId: string, locale: string,
): Promise<void> {
  await apiFetch<void>(`/pages/${pageId}/blocks/${blockId}/translations/${locale}/`, {
    method: 'DELETE',
  })
}
