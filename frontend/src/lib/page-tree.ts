import type { Page } from './pages'

export interface PageTreeNode {
  page: Page
  depth: number
  children: PageTreeNode[]
}

/** Build a hierarchical tree from a flat list of pages. */
export function buildTree(pages: Page[]): PageTreeNode[] {
  const byParent = new Map<number | null, Page[]>()
  for (const page of pages) {
    const list = byParent.get(page.parent) ?? []
    list.push(page)
    byParent.set(page.parent, list)
  }

  const sortChildren = (list: Page[]) =>
    [...list].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))

  const buildLevel = (parent: number | null, depth: number): PageTreeNode[] =>
    sortChildren(byParent.get(parent) ?? []).map((page) => ({
      page,
      depth,
      children: buildLevel(page.id, depth + 1),
    }))

  return buildLevel(null, 0)
}

/** Flatten a tree to a linear list, preserving depth for indentation. */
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

/** Returns the ids of all descendants of `pageId` (recursive). */
export function getDescendantIds(pages: Page[], pageId: number): Set<number> {
  const result = new Set<number>()
  const walk = (parentId: number) => {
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

/** Returns the pages eligible to be a parent of `currentId`. Excludes the page itself and any of its descendants. */
export function getAvailableParents(pages: Page[], currentId?: number): Page[] {
  if (!currentId) return pages
  const excluded = getDescendantIds(pages, currentId)
  excluded.add(currentId)
  return pages.filter((p) => !excluded.has(p.id))
}

/** Returns the siblings of `pageId` (pages with the same parent), sorted by order then title. */
export function getSiblings(pages: Page[], pageId: number): Page[] {
  const target = pages.find((p) => p.id === pageId)
  if (!target) return []
  return pages
    .filter((p) => p.parent === target.parent)
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
}

/** Local slugify approximation matching Django's slugify for preview purposes. */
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
