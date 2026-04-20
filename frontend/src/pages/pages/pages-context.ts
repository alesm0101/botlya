import { createContext, useContext } from 'react'
import type { Page } from '@/lib/pages'

export interface PagesContextValue {
  pages: Page[]
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
  /** Replace a page in the local list (after edit) or add it (after create). */
  upsertPage: (page: Page) => void
  /** Remove a page from the local list (after delete). */
  removePage: (id: number) => void
  /** Currently selected locale — all pages in `pages` are filtered by it. */
  locale: string
  /** Supported locales for the active workspace. */
  supportedLocales: string[]
  /** Change the selected locale (updates URL + refetches). */
  setLocale: (locale: string) => void
}

export const PagesContext = createContext<PagesContextValue | null>(null)

export function usePagesContext(): PagesContextValue {
  const ctx = useContext(PagesContext)
  if (!ctx) {
    throw new Error('usePagesContext must be used within <PagesLayout>')
  }
  return ctx
}
