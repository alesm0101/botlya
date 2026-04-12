import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Layers,
  Pencil,
  Plus,
  Trash2,
  Type,
} from 'lucide-react'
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
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  createBlock,
  deleteBlock,
  updateBlock,
  type BlockType,
  type BlockWritable,
  type PageBlock,
} from '@/lib/pages'
import { BlockEditorSheet } from './BlockEditorSheet'
import { cn } from '@/lib/utils'

interface Props {
  pageId: number
  blocks: PageBlock[]
  canEdit: boolean
  canDelete: boolean
  onChange: (blocks: PageBlock[]) => void
}

const BLOCK_ICONS: Record<BlockType, typeof Type> = {
  text: Type,
  image: ImageIcon,
  hero: Layers,
  gallery: Layers,
}

function blockSummary(block: PageBlock): string {
  const c = block.content as Record<string, unknown>
  switch (block.block_type) {
    case 'text':
      return typeof c.body === 'string' ? c.body.slice(0, 80) : ''
    case 'image':
      return (typeof c.alt === 'string' && c.alt) || (typeof c.caption === 'string' && c.caption) || ''
    case 'hero':
      return typeof c.title === 'string' ? c.title : ''
    case 'gallery':
      return Array.isArray(c.images) ? `${c.images.length} images` : ''
    default:
      return ''
  }
}

export function BlocksEditor({ pageId, blocks, canEdit, canDelete, onChange }: Props) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<{ block: PageBlock | null; type: BlockType } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PageBlock | null>(null)
  const [saving, setSaving] = useState(false)

  const sortedBlocks = [...blocks].sort((a, b) => a.order - b.order)

  const handleAdd = (type: BlockType) => {
    setEditing({ block: null, type })
  }

  const handleSave = async (data: BlockWritable, image: File | null) => {
    setSaving(true)
    try {
      if (editing?.block) {
        const updated = await updateBlock(pageId, editing.block.id, data, image)
        onChange(blocks.map((b) => (b.id === updated.id ? updated : b)))
        toast.success(t('pages.toasts.blockSaved'))
      } else {
        const order = sortedBlocks.length
        const created = await createBlock(pageId, { ...data, order }, image)
        onChange([...blocks, created])
        toast.success(t('pages.toasts.blockCreated'))
      }
      setEditing(null)
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleMove = async (block: PageBlock, direction: 'up' | 'down') => {
    const idx = sortedBlocks.findIndex((b) => b.id === block.id)
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= sortedBlocks.length) return
    const other = sortedBlocks[swapIdx]
    setSaving(true)
    try {
      const [a, b] = await Promise.all([
        updateBlock(pageId, block.id, { order: other.order }),
        updateBlock(pageId, other.id, { order: block.order }),
      ])
      onChange(blocks.map((blk) => (blk.id === a.id ? a : blk.id === b.id ? b : blk)))
      toast.success(t('pages.toasts.reordered'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    setSaving(true)
    try {
      await deleteBlock(pageId, pendingDelete.id)
      onChange(blocks.filter((b) => b.id !== pendingDelete.id))
      setPendingDelete(null)
      toast.success(t('pages.toasts.blockDeleted'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-white p-6 ring-1 ring-slate-200">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">{t('pages.editor.blocks')}</h2>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  {t('pages.blocks.add')}
                </Button>
              }
            />
            <DropdownMenuContent align="end" sideOffset={6} className="w-44">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => handleAdd('text')}>
                  <Type />
                  {t('pages.blocks.types.text')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleAdd('image')}>
                  <ImageIcon />
                  {t('pages.blocks.types.image')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleAdd('hero')}>
                  <Layers />
                  {t('pages.blocks.types.hero')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleAdd('gallery')}>
                  <Layers />
                  {t('pages.blocks.types.gallery')}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {sortedBlocks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-400">
          {t('pages.blocks.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sortedBlocks.map((block, idx) => {
            const Icon = BLOCK_ICONS[block.block_type]
            const isFirst = idx === 0
            const isLast = idx === sortedBlocks.length - 1
            return (
              <li
                key={block.id}
                className="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50/40 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-md bg-indigo-50 text-indigo-500">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className={cn('uppercase')}>
                        {t(`pages.blocks.types.${block.block_type}`)}
                      </Badge>
                      <span className="text-xs text-slate-400">#{block.order}</span>
                    </div>
                    <p className="truncate text-sm text-slate-700">{blockSummary(block) || '—'}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canEdit && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={isFirst || saving}
                        onClick={() => handleMove(block, 'up')}
                        aria-label={t('pages.editor.moveUp')}
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={isLast || saving}
                        onClick={() => handleMove(block, 'down')}
                        aria-label={t('pages.editor.moveDown')}
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setEditing({ block, type: block.block_type })}
                        aria-label={t('pages.editor.editBlock')}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                  {canDelete && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setPendingDelete(block)}
                      aria-label={t('pages.editor.deleteBlock')}
                    >
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <BlockEditorSheet
        open={!!editing}
        block={editing?.block ?? null}
        blockType={editing?.type ?? null}
        saving={saving}
        onClose={() => setEditing(null)}
        onSave={handleSave}
      />

      <Dialog open={!!pendingDelete} onOpenChange={(v) => !v && setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('pages.blocks.confirmDeleteTitle')}</DialogTitle>
            <DialogDescription>{t('pages.blocks.confirmDeleteDescription')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={saving}>
              {t('pages.editor.cancel')}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={saving}>
              {t('pages.editor.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
