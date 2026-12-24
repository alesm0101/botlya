import { describe, expect, it } from 'vitest'
import { makePage, makePageTranslation } from '@/test/factories'
import { buildTree, getAvailableParents } from './page-tree'

const page = (id: string, parent: string | null, order = 0, title = id) =>
  makePage({ id, parent, order, translations: [makePageTranslation({ title })] })

describe('getAvailableParents', () => {
  // home ─ about ─ team
  //      └ contact
  const pages = [page('home', null), page('about', 'home'), page('team', 'about'), page('contact', 'home')]

  it('never offers the page itself or any of its descendants (no cycles)', () => {
    expect(getAvailableParents(pages, 'about').map((p) => p.id)).toEqual(['home', 'contact'])
    expect(getAvailableParents(pages, 'home')).toEqual([])
  })

  it('offers every page to a page that does not exist yet', () => {
    expect(getAvailableParents(pages)).toEqual(pages)
  })
})

describe('buildTree', () => {
  it('nests pages under their parent, ordered by position then title', () => {
    const tree = buildTree([
      page('b', null, 1, 'Beta'),
      page('a2', null, 0, 'Zeta'),
      page('a1', null, 0, 'Alpha'),
      page('child', 'a1', 0, 'Child'),
    ], 'en')

    expect(tree.map((n) => n.page.id)).toEqual(['a1', 'a2', 'b'])
    expect(tree[0].children.map((n) => [n.page.id, n.depth])).toEqual([['child', 1]])
  })
})
