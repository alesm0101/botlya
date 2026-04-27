import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

/**
 * URL-driven boolean flag bound to a query param. The modal is open whenever
 * `?<key>=1` is present, and `closeFlag` strips the param.
 *
 * Use this for modals where the URL shape `?new=1` / `?edit=1` reads cleaner
 * than the generic `?modal=<key>` pattern from `useUrlModal`. Pair with a
 * sibling param (e.g. `?parent=<id>`) when the modal needs context.
 *
 * Usage:
 *   const newPage = useUrlFlag('new')
 *   <Button onClick={() => newPage.openFlag()}>New</Button>
 *   <Dialog open={newPage.open} onOpenChange={(v) => !v && newPage.closeFlag()}>...</Dialog>
 */
export function useUrlFlag(key: string) {
  const [searchParams, setSearchParams] = useSearchParams()
  const open = searchParams.get(key) === '1'

  const openFlag = useCallback((extra?: Record<string, string | null | undefined>) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      params.set(key, '1')
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          if (v == null || v === '') params.delete(k)
          else params.set(k, v)
        }
      }
      return params
    })
  }, [key, setSearchParams])

  const closeFlag = useCallback((extraToRemove: string[] = []) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      params.delete(key)
      for (const k of extraToRemove) params.delete(k)
      return params
    }, { replace: true })
  }, [key, setSearchParams])

  return { open, openFlag, closeFlag }
}
