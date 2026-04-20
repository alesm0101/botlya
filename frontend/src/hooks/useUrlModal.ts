import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

export interface UrlModalContext {
  /** Optional id for modals that target a specific entity (edit-block, edit-category, etc.). */
  modalId?: string | number
}

/**
 * URL-driven modal state. Binds a `?modal=<key>` query param to a modal's
 * open/closed state so the modal is openable programmatically via URL,
 * bookmarkable, and closes cleanly with the browser Back button.
 *
 * Supports an optional `?modal_id=<id>` context for modals keyed by entity.
 *
 * Usage:
 *   const { open, openModal, closeModal, modalId } = useUrlModal('edit-block')
 *   <Button onClick={() => openModal({ modalId: block.id })}>Edit</Button>
 *   <Dialog open={open} onOpenChange={(v) => !v && closeModal()}>...</Dialog>
 */
export function useUrlModal(key: string) {
  const [searchParams, setSearchParams] = useSearchParams()
  const open = searchParams.get('modal') === key
  const modalId = open ? searchParams.get('modal_id') : null

  const openModal = useCallback((ctx?: UrlModalContext) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      params.set('modal', key)
      if (ctx?.modalId != null) {
        params.set('modal_id', String(ctx.modalId))
      } else {
        params.delete('modal_id')
      }
      return params
    })
  }, [key, setSearchParams])

  const closeModal = useCallback(() => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      if (params.get('modal') === key) {
        params.delete('modal')
        params.delete('modal_id')
      }
      return params
    }, { replace: true })
  }, [key, setSearchParams])

  return { open, openModal, closeModal, modalId }
}
