import type { Page } from './pages'

export interface PageTreeNode {
  page: Page
  depth: number
  children: PageTreeNode[]
}

export function displayTitle(page: Page, defaultLocale: string): string {
  const preferred = page.translations.find((t) => t.locale === defaultLocale)
  return preferred?.title ?? page.translations[0]?.title ?? ''
}

export function displaySlug(page: Page, defaultLocale: string): string {
  const preferred = page.translations.find((t) => t.locale === defaultLocale)
  return preferred?.slug ?? page.translations[0]?.slug ?? ''
}

/** Build a hierarchical tree from a flat list of pages. Sorted by canonical order. */
export function buildTree(pages: Page[], defaultLocale = 'es'): PageTreeNode[] {
  const byParent = new Map<string | null, Page[]>()
  for (const page of pages) {
    const list = byParent.get(page.parent) ?? []
    list.push(page)
    byParent.set(page.parent, list)
  }

  const sortChildren = (list: Page[]) =>
    [...list].sort(
      (a, b) =>
        a.order - b.order ||
        displayTitle(a, defaultLocale).localeCompare(displayTitle(b, defaultLocale)),
    )

  const buildLevel = (parent: string | null, depth: number): PageTreeNode[] =>
    sortChildren(byParent.get(parent) ?? []).map((page) => ({
      page,
      depth,
      children: buildLevel(page.id, depth + 1),
    }))

  return buildLevel(null, 0)
}

export function flattenTree(nodes: PageTreeNode[]): PageTreeNode[] {
  const out: PageTreeNode[] = []
  const walk = (list: PageTreeNode[]) => {
    for (const node of list) {
      out.push(node)
      walk(node.children)
    }
  }
  walk(nodes)
  return out
}

export function getDescendantIds(pages: Page[], pageId: string): Set<string> {
  const result = new Set<string>()
  const walk = (parentId: string) => {
    for (const page of pages) {
      if (page.parent === parentId) {
        result.add(page.id)
        walk(page.id)
      }
    }
  }
  walk(pageId)
  return result
}

export function getAvailableParents(pages: Page[], currentId?: string): Page[] {
  if (!currentId) return pages
  const excluded = getDescendantIds(pages, currentId)
  excluded.add(currentId)
  return pages.filter((p) => !excluded.has(p.id))
}

export function getSiblings(
  pages: Page[], pageId: string, defaultLocale = 'es',
): Page[] {
  const target = pages.find((p) => p.id === pageId)
  if (!target) return []
  return pages
    .filter((p) => p.parent === target.parent)
    .sort(
      (a, b) =>
        a.order - b.order ||
        displayTitle(a, defaultLocale).localeCompare(displayTitle(b, defaultLocale)),
    )
}

export function slugifyPreview(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
}
