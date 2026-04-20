import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Block, BlockApi, BlockTypeConfig } from './types'

interface BlockListEditorProps {
  blocks: Block[]
  blockTypes: BlockTypeConfig[]
  api: BlockApi
  canEdit: boolean
  onChange: (blocks: Block[]) => void
  onEditBlock: (block: Block | null, blockType: string) => void
}

function blockSummary(block: Block): string {
  const c = block.content as Record<string, unknown>
  if (c.title) return String(c.title).slice(0, 80)
  if (c.body) return String(c.body).slice(0, 80)
  if (c.question) return String(c.question).slice(0, 80)
  if (Array.isArray(c.items)) return `${c.items.length} item(s)`
  if (Array.isArray(c.images)) return `${c.images.length} image(s)`
  return ''
}

export function BlockListEditor({
  blocks,
  blockTypes,
  api,
  canEdit,
  onChange,
  onEditBlock,
}: BlockListEditorProps) {
  const { t } = useTranslation()
  const [pendingDelete, setPendingDelete] = useState<Block | null>(null)
  const [saving, setSaving] = useState(false)

  const sorted = [...blocks].sort((a, b) => a.order - b.order)

  const iconMap = Object.fromEntries(blockTypes.map((bt) => [bt.type, bt]))

  const handleMove = async (block: Block, direction: 'up' | 'down') => {
    const idx = sorted.findIndex((b) => b.id === block.id)
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= sorted.length) return

    const other = sorted[swapIdx]
    setSaving(true)
    try {
      const [updatedA, updatedB] = await Promise.all([
        api.update(block.id, { order: other.order }),
        api.update(other.id, { order: block.order }),
      ])
      const updated = blocks.map((b) => {
        if (b.id === updatedA.id) return updatedA
        if (b.id === updatedB.id) return updatedB
        return b
      })
      onChange(updated)
    } catch {
      toast.error(t('blocks.errors.reorder', { defaultValue: 'Could not reorder blocks' }))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    setSaving(true)
    try {
      await api.remove(pendingDelete.id)
      onChange(blocks.filter((b) => b.id !== pendingDelete.id))
      toast.success(t('blocks.toasts.deleted', { defaultValue: 'Block deleted' }))
    } catch {
      toast.error(t('blocks.errors.delete', { defaultValue: 'Could not delete block' }))
    } finally {
      setPendingDelete(null)
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {sorted.map((block, idx) => {
        const config = iconMap[block.block_type]
        const Icon = config?.icon
        return (
          <div
            key={block.id}
            className="flex items-center gap-3 rounded-xl border border-border bg-card p-3"
          >
            {Icon && <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />}
            <Badge variant="outline" className="shrink-0">
              {config?.label ?? block.block_type}
            </Badge>
            <button
              type="button"
              className="flex-1 truncate text-left text-sm text-muted-foreground"
              onClick={() => onEditBlock(block, block.block_type)}
              disabled={!canEdit}
            >
              {blockSummary(block) || t('blocks.empty', { defaultValue: 'Empty block' })}
            </button>
            {canEdit && (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onEditBlock(block, block.block_type)}
                  disabled={saving}
                  aria-label={t('blocks.edit', { defaultValue: 'Edit block' })}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleMove(block, 'up')}
                  disabled={idx === 0 || saving}
                  aria-label="Move up"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => handleMove(block, 'down')}
                  disabled={idx === sorted.length - 1 || saving}
                  aria-label="Move down"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setPendingDelete(block)}
                  disabled={saving}
                  aria-label="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                </Button>
              </div>
            )}
          </div>
        )
      })}

      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            <Plus className="h-4 w-4" />
            {t('blocks.addBlock', { defaultValue: 'Add block' })}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="w-48">
            {blockTypes.map((bt) => {
              const Icon = bt.icon
              return (
                <DropdownMenuItem
                  key={bt.type}
                  onClick={() => onEditBlock(null, bt.type)}
                >
                  <Icon className="mr-2 h-4 w-4" />
                  {bt.label}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <Dialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('blocks.confirmDelete.title', { defaultValue: 'Delete block' })}
            </DialogTitle>
            <DialogDescription>
              {t('blocks.confirmDelete.description', {
                defaultValue: 'This block will be permanently removed.',
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={saving}>
              {t('blocks.confirmDelete.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={saving}>
              {t('blocks.confirmDelete.confirm', { defaultValue: 'Delete' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
