import { createContext, useContext } from 'react'
import type { Page } from '@/lib/pages'

export interface PagesContextValue {
  pages: Page[]
  loading: boolean
  error: string | null
  refetch: () => Promise<void>
  upsertPage: (page: Page) => void
  removePage: (id: string) => void
  defaultLocale: string
  supportedLocales: string[]
}

export const PagesContext = createContext<PagesContextValue | null>(null)

export function usePagesContext(): PagesContextValue {
  const ctx = useContext(PagesContext)
  if (!ctx) throw new Error('usePagesContext must be used within <PagesLayout>')
  return ctx
}
