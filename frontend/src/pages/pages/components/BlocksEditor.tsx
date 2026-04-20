import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Image as ImageIcon, Layers, Type } from 'lucide-react'
import { BlockListEditor } from '@/components/blocks/BlockListEditor'
import type { Block, BlockTypeConfig } from '@/components/blocks/types'
import { useUrlModal } from '@/hooks/useUrlModal'
import {
  createBlock,
  deleteBlock,
  updateBlock,
  type BlockType,
  type BlockWritable,
  type PageBlock,
} from '@/lib/pages'
import { BlockEditorSheet } from './BlockEditorSheet'

interface Props {
  pageId: number
  blocks: PageBlock[]
  canEdit: boolean
  canDelete: boolean
  onChange: (blocks: PageBlock[]) => void
}

const PAGE_BLOCK_TYPES: BlockTypeConfig[] = [
  { type: 'text', label: 'Text', icon: Type },
  { type: 'image', label: 'Image', icon: ImageIcon },
  { type: 'hero', label: 'Hero', icon: Layers },
  { type: 'gallery', label: 'Gallery', icon: Layers },
]

export function BlocksEditor({ pageId, blocks, canEdit, canDelete, onChange }: Props) {
  const { t } = useTranslation()
  const editBlockModal = useUrlModal('edit-block')
  const [saving, setSaving] = useState(false)

  // Derive the block being edited from the URL.
  //   modal_id=<number>   → editing an existing block.
  //   modal_id=new:<type> → creating a new block of that type.
  const editing: { block: PageBlock | null; type: BlockType } | null = (() => {
    if (!editBlockModal.open || !editBlockModal.modalId) return null
    const id = editBlockModal.modalId
    if (id.startsWith('new:')) {
      return { block: null, type: id.slice(4) as BlockType }
    }
    const block = blocks.find((b) => String(b.id) === id)
    if (!block) return null
    return { block, type: block.block_type as BlockType }
  })()

  const blockApi = {
    create: (data: { block_type: string; content?: Record<string, unknown>; order?: number }, image?: File | null) =>
      createBlock(pageId, data as { block_type: BlockType; content?: Record<string, unknown>; order?: number }, image),
    update: (blockId: number, data: { block_type?: string; content?: Record<string, unknown>; order?: number }, image?: File | null) =>
      updateBlock(pageId, blockId, data as Partial<{ block_type: BlockType; content?: Record<string, unknown>; order?: number }>, image),
    remove: (blockId: number) => deleteBlock(pageId, blockId),
  }

  const handleEditBlock = (block: Block | null, blockType: string) => {
    const modalId = block ? block.id : `new:${blockType}`
    editBlockModal.openModal({ modalId })
  }

  const handleSave = async (data: BlockWritable, image: File | null) => {
    setSaving(true)
    try {
      if (editing?.block) {
        const updated = await updateBlock(pageId, editing.block.id, data, image)
        onChange(blocks.map((b) => (b.id === updated.id ? updated : b)))
        toast.success(t('pages.toasts.blockSaved'))
      } else {
        const order = blocks.length > 0 ? Math.max(...blocks.map((b) => b.order)) + 1 : 0
        const created = await createBlock(pageId, { ...data, order }, image)
        onChange([...blocks, created])
        toast.success(t('pages.toasts.blockCreated'))
      }
      editBlockModal.closeModal()
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-card p-6 border border-border">
      <h2 className="text-base font-semibold text-foreground">{t('pages.editor.blocks')}</h2>

      <BlockListEditor
        blocks={blocks as Block[]}
        blockTypes={PAGE_BLOCK_TYPES}
        api={blockApi}
        canEdit={canEdit && canDelete}
        onChange={(updated) => onChange(updated as PageBlock[])}
        onEditBlock={handleEditBlock}
      />

      <BlockEditorSheet
        open={!!editing}
        block={editing?.block ?? null}
        blockType={editing?.type ?? null}
        saving={saving}
        onClose={editBlockModal.closeModal}
        onSave={handleSave}
      />
    </div>
  )
}
