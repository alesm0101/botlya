import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

/**
 * URL-driven modal state. Binds a `?modal=<key>` query param to a modal's
 * open/closed state so the modal is openable programmatically via URL,
 * bookmarkable, and closes cleanly with the browser Back button.
 *
 * Usage:
 *   const { open, openModal, closeModal } = useUrlModal('change-password')
 *   <Dialog open={open} onOpenChange={(v) => !v && closeModal()}>...</Dialog>
 *   <Button onClick={openModal}>Open</Button>
 */
export function useUrlModal(key: string) {
  const [searchParams, setSearchParams] = useSearchParams()
  const open = searchParams.get('modal') === key

  const openModal = useCallback(() => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      params.set('modal', key)
      return params
    })
  }, [key, setSearchParams])

  const closeModal = useCallback(() => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      if (params.get('modal') === key) params.delete('modal')
      return params
    }, { replace: true })
  }, [key, setSearchParams])

  return { open, openModal, closeModal }
}
