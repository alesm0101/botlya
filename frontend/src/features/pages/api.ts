import { apiFetch } from '@/shared/api/client'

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
type PageType = 'page' | 'service'
type TranslationStatus = 'draft' | 'published' | 'stale'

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

export interface PageBlockGalleryImageTranslation {
  id: string
  locale: string
  alt: string
  caption: string
  link_url: string
  link_label: string
  created_at: string
  updated_at: string
}

export interface PageBlockGalleryImage {
  id: string
  // DRF returns "" (empty string) for an unset ImageField with blank=True,
  // not null. Keep this aligned with the wire shape.
  image: string
  external_url: string
  order: number
  is_cover: boolean
  translations: PageBlockGalleryImageTranslation[]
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
  gallery_images: PageBlockGalleryImage[]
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

/** Throws a 409 slug_conflict error when a translation slug was reused by
 *  live content while in the trash — retry with override=true to restore
 *  with auto-suffixed slugs (see lib/lifecycle.ts). */
export async function restorePage(id: string, override = false): Promise<Page> {
  return apiFetch<Page>(`/pages/${id}/restore/`, {
    method: 'POST',
    body: JSON.stringify({ override }),
  })
}

export async function listPagesTrash(): Promise<Page[]> {
  return apiFetch<Page[]>('/pages/trash/')
}

export async function permanentlyDeletePage(id: string): Promise<void> {
  await apiFetch<void>(`/pages/${id}/permanent/`, { method: 'DELETE' })
}

// ----- Page translations -----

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

/** Soft delete — recoverable via the translations trash + restore. */
export async function deletePageTranslation(
  pageId: string,
  locale: string,
): Promise<void> {
  await apiFetch<void>(`/pages/${pageId}/translations/${locale}/`, {
    method: 'DELETE',
  })
}

export async function listPageTranslationsTrash(
  pageId: string,
): Promise<PageTranslation[]> {
  return apiFetch<PageTranslation[]>(`/pages/${pageId}/translations/trash/`)
}

/** Throws a 409 RestoreConflictError (slug_conflict / locale_conflict) when
 *  the slug or locale was reused after the delete — see lib/lifecycle.ts. */
export async function restorePageTranslation(
  pageId: string,
  locale: string,
  override = false,
): Promise<PageTranslation> {
  return apiFetch<PageTranslation>(
    `/pages/${pageId}/translations/${locale}/restore/`,
    { method: 'POST', body: JSON.stringify({ override }) },
  )
}

// ----- Blocks -----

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

export async function listBlocksTrash(pageId: string): Promise<PageBlock[]> {
  return apiFetch<PageBlock[]>(`/pages/${pageId}/blocks/trash/`)
}

export async function restoreBlock(
  pageId: string,
  blockId: string,
): Promise<PageBlock> {
  return apiFetch<PageBlock>(`/pages/${pageId}/blocks/${blockId}/restore/`, {
    method: 'POST',
  })
}

/** Soft delete — the block (and its translations) is recoverable via
 *  listBlocksTrash + restoreBlock. */
export async function deleteBlock(pageId: string, blockId: string): Promise<void> {
  await apiFetch<void>(`/pages/${pageId}/blocks/${blockId}/`, { method: 'DELETE' })
}

export async function clearBlockImage(pageId: string, blockId: string): Promise<PageBlock> {
  return apiFetch<PageBlock>(`/pages/${pageId}/blocks/${blockId}/clear-image/`, {
    method: 'POST',
  })
}

// ----- Block translations -----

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

// ----- Gallery images -----

// Discriminated by an explicit `kind` literal so `{}` doesn't satisfy the
// type (which it does under the `?: never` pattern). Forces callers to pick
// one and one only; the BE enforces mutual exclusion server-side too.
export type GalleryImageCreate =
  | {
      kind: 'file'
      file: File
      order?: number
      is_cover?: boolean
    }
  | {
      kind: 'url'
      external_url: string
      order?: number
      is_cover?: boolean
    }

export interface GalleryImageUpdate {
  external_url?: string
  order?: number
  is_cover?: boolean
}

export async function createGalleryImage(
  pageId: string, blockId: string, data: GalleryImageCreate,
): Promise<PageBlockGalleryImage> {
  const base = `/pages/${pageId}/blocks/${blockId}/gallery-images/`
  if (data.kind === 'file') {
    const fd = new FormData()
    fd.append('image', data.file)
    if (data.order !== undefined) fd.append('order', String(data.order))
    if (data.is_cover !== undefined) fd.append('is_cover', String(data.is_cover))
    return apiFetch<PageBlockGalleryImage>(base, { method: 'POST', body: fd })
  }
  return apiFetch<PageBlockGalleryImage>(base, {
    method: 'POST',
    body: JSON.stringify({
      external_url: data.external_url,
      order: data.order,
      is_cover: data.is_cover,
    }),
  })
}

export async function updateGalleryImage(
  pageId: string, blockId: string, imageId: string,
  patch: GalleryImageUpdate,
  file?: File | null,
): Promise<PageBlockGalleryImage> {
  const url = `/pages/${pageId}/blocks/${blockId}/gallery-images/${imageId}/`
  if (file instanceof File) {
    // Replacing the uploaded image: multipart PATCH carrying the new file
    // plus any other patch fields. Caller must clear `external_url` (empty
    // string) if the row previously stored an external link, otherwise
    // the BE rejects with "image and external_url are mutually exclusive".
    const fd = new FormData()
    fd.append('image', file)
    if (patch.external_url !== undefined) fd.append('external_url', patch.external_url)
    if (patch.order !== undefined) fd.append('order', String(patch.order))
    if (patch.is_cover !== undefined) fd.append('is_cover', String(patch.is_cover))
    return apiFetch<PageBlockGalleryImage>(url, { method: 'PATCH', body: fd })
  }
  return apiFetch<PageBlockGalleryImage>(url, {
    method: 'PATCH', body: JSON.stringify(patch),
  })
}

export async function deleteGalleryImage(
  pageId: string, blockId: string, imageId: string,
): Promise<void> {
  await apiFetch<void>(
    `/pages/${pageId}/blocks/${blockId}/gallery-images/${imageId}/`,
    { method: 'DELETE' },
  )
}

export async function reorderGalleryImages(
  pageId: string, blockId: string, items: { id: string; order: number }[],
): Promise<PageBlockGalleryImage[]> {
  return apiFetch<PageBlockGalleryImage[]>(
    `/pages/${pageId}/blocks/${blockId}/gallery-images/reorder/`,
    { method: 'POST', body: JSON.stringify({ items }) },
  )
}

export async function upsertGalleryImageTranslation(
  pageId: string, blockId: string, imageId: string, locale: string,
  data: { alt?: string; caption?: string; link_url?: string; link_label?: string },
): Promise<PageBlockGalleryImageTranslation> {
  const base = `/pages/${pageId}/blocks/${blockId}/gallery-images/${imageId}/translations/`
  try {
    return await apiFetch<PageBlockGalleryImageTranslation>(`${base}${locale}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    })
  } catch (err) {
    if ((err as { status?: number }).status === 404) {
      return apiFetch<PageBlockGalleryImageTranslation>(base, {
        method: 'POST',
        body: JSON.stringify({ locale, ...data }),
      })
    }
    throw err
  }
}
