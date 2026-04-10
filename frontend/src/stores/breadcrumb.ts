import { create } from 'zustand'

/**
 * Allows individual pages to extend the breadcrumb with a dynamic label
 * (e.g. the title of the currently edited Page or Product). The Breadcrumb
 * component appends this label as the last segment when set.
 *
 * Usage from a page:
 *   const setExtraLabel = useBreadcrumbStore((s) => s.setExtraLabel)
 *   useEffect(() => {
 *     setExtraLabel(page?.title ?? null)
 *     return () => setExtraLabel(null)
 *   }, [page?.title, setExtraLabel])
 */
interface BreadcrumbState {
  extraLabel: string | null
  setExtraLabel: (label: string | null) => void
}

export const useBreadcrumbStore = create<BreadcrumbState>((set) => ({
  extraLabel: null,
  setExtraLabel: (label) => set({ extraLabel: label }),
}))
