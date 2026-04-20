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

export interface PageBlock {
  id: number
  block_type: BlockType
  content: Record<string, unknown>
  image: string
  order: number
  created_at: string
  updated_at: string
}

export interface Page {
  id: number
  workspace: number
  type: PageType
  linked_service: number | null
  title: string
  slug: string
  subtitle: string
  description: string
  short_description: string
  parent: number | null
  order: number
  status: Status
  locale: string
  translation_group: string
  meta_title: string
  meta_description: string
  blocks: PageBlock[]
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface PageWritable {
  title: string
  type?: PageType
  linked_service?: number | null
  subtitle?: string
  description?: string
  short_description?: string
  parent?: number | null
  order?: number
  status?: Status
  locale?: string
  meta_title?: string
  meta_description?: string
}

export interface BlockWritable {
  block_type: BlockType
  content?: Record<string, unknown>
  order?: number
}

interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

// ----- Pages -----

export async function listPages(locale?: string): Promise<Page[]> {
  const params = locale ? `?locale=${locale}` : ''
  const res = await apiFetch<Paginated<Page>>(`/pages/${params}`)
  return res.results
}

export async function getPageTranslations(id: number): Promise<{ id: number; locale: string; title: string; slug: string }[]> {
  return apiFetch(`/pages/${id}/translations/`)
}

export async function translatePage(
  id: number,
  locale: string,
  skipTranslation = false,
): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/translate/`, {
    method: 'POST',
    body: JSON.stringify({ locale, skip_translation: skipTranslation }),
  })
}


export async function getPage(id: number): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/`)
}

export async function createPage(data: PageWritable): Promise<Page> {
  return apiFetch<Page>('/pages/', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updatePage(id: number, data: Partial<PageWritable>): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deletePage(id: number): Promise<void> {
  await apiFetch<void>(`/pages/${id}/`, { method: 'DELETE' })
}

export async function restorePage(id: number): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/restore/`, { method: 'POST' })
}

// ----- Blocks -----

export async function listBlocks(pageId: number): Promise<PageBlock[]> {
  // Nested viewset returns an unpaginated array.
  return apiFetch<PageBlock[]>(`/pages/${pageId}/blocks/`)
}

function buildBlockBody(data: BlockWritable, image?: File | null): BodyInit {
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

export async function createBlock(
  pageId: number,
  data: BlockWritable,
  image?: File | null,
): Promise<PageBlock> {
  return apiFetch<PageBlock>(`/pages/${pageId}/blocks/`, {
    method: 'POST',
    body: buildBlockBody(data, image),
  })
}

export async function updateBlock(
  pageId: number,
  blockId: number,
  data: Partial<BlockWritable>,
  image?: File | null,
): Promise<PageBlock> {
  if (image instanceof File) {
    const fd = new FormData()
    if (data.block_type) fd.append('block_type', data.block_type)
    if (data.content !== undefined) fd.append('content', JSON.stringify(data.content))
    if (data.order !== undefined) fd.append('order', String(data.order))
    fd.append('image', image)
    return apiFetch<PageBlock>(`/pages/${pageId}/blocks/${blockId}/`, {
      method: 'PATCH',
      body: fd,
    })
  }
  return apiFetch<PageBlock>(`/pages/${pageId}/blocks/${blockId}/`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  })
}

export async function deleteBlock(pageId: number, blockId: number): Promise<void> {
  await apiFetch<void>(`/pages/${pageId}/blocks/${blockId}/`, { method: 'DELETE' })
}
