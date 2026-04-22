import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowDown, ArrowUp, Calendar, HelpCircle, Image as ImageIcon, Images,
  Info, Layers, List, ListChecks, MousePointerClick, Pencil, Plus, Quote,
  Trash2, Type,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useUrlModal } from '@/hooks/useUrlModal'
import {
  deleteBlock, updateBlock,
  type BlockType, type PageBlock, type PageBlockTranslation,
} from '@/lib/pages'
import { BlockEditDialog, type BlockEditTarget } from './BlockEditDialog'

const BLOCK_TYPES: { type: BlockType; label: string; icon: LucideIcon }[] = [
  { type: 'text', label: 'Text', icon: Type },
  { type: 'hero', label: 'Hero', icon: Layers },
  { type: 'image', label: 'Image', icon: ImageIcon },
  { type: 'gallery', label: 'Gallery', icon: Images },
  { type: 'highlights', label: 'Highlights', icon: ListChecks },
  { type: 'faq', label: 'FAQ', icon: HelpCircle },
  { type: 'testimonials', label: 'Testimonials', icon: Quote },
  { type: 'cta', label: 'CTA', icon: MousePointerClick },
  { type: 'booking', label: 'Booking', icon: Calendar },
  { type: 'service_list', label: 'Service list', icon: List },
  { type: 'service_detail', label: 'Service detail', icon: Info },
]

const ICON_BY_TYPE: Record<string, LucideIcon> = Object.fromEntries(
  BLOCK_TYPES.map((bt) => [bt.type, bt.icon]),
)

function summary(block: PageBlock, locale: string): string {
  const tr =
    block.translations.find((t) => t.locale === locale) ??
    block.translations[0]
  if (!tr) return '(no content yet)'
  const c = tr.content as Record<string, unknown>
  if (typeof c.title === 'string' && c.title) return c.title.slice(0, 100)
  if (typeof c.body === 'string' && c.body) return c.body.slice(0, 100)
  if (typeof c.caption === 'string' && c.caption) return c.caption.slice(0, 100)
  if (Array.isArray(c.items)) return `${c.items.length} item(s)`
  if (Array.isArray(c.images)) return `${c.images.length} image(s)`
  return '(empty)'
}

interface Props {
  pageId: string
  locale: string
  blocks: PageBlock[]
  onBlocksChange: (blocks: PageBlock[]) => void
}

export function BlocksSection({ pageId, locale, blocks, onBlocksChange }: Props) {
  const { t } = useTranslation()
  const editModal = useUrlModal('edit-block')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<PageBlock | null>(null)
  const [saving, setSaving] = useState(false)

  const sorted = [...blocks].sort((a, b) => a.order - b.order)

  const target: BlockEditTarget | null = (() => {
    if (!editModal.open || !editModal.modalId) return null
    const id = editModal.modalId
    if (id.startsWith('new:')) {
      return { kind: 'new', type: id.slice(4) as BlockType }
    }
    const block = blocks.find((b) => b.id === id)
    return block ? { kind: 'edit', block } : null
  })()

  const openEdit = (block: PageBlock) =>
    editModal.openModal({ modalId: block.id })

  const openNew = (type: BlockType) => {
    setPickerOpen(false)
    editModal.openModal({ modalId: `new:${type}` })
  }

  const handleMove = async (block: PageBlock, direction: 'up' | 'down') => {
    const idx = sorted.findIndex((b) => b.id === block.id)
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= sorted.length) return
    const other = sorted[swapIdx]
    setSaving(true)
    try {
      const [a, b] = await Promise.all([
        updateBlock(pageId, block.id, { order: other.order }),
        updateBlock(pageId, other.id, { order: block.order }),
      ])
      onBlocksChange(
        blocks.map((x) =>
          x.id === a.id ? a : x.id === b.id ? b : x,
        ),
      )
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not reorder' }))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    setSaving(true)
    try {
      await deleteBlock(pageId, pendingDelete.id)
      onBlocksChange(blocks.filter((b) => b.id !== pendingDelete.id))
      toast.success(t('pages.blocks.deleted', { defaultValue: 'Block deleted' }))
    } catch {
      toast.error(t('pages.blocks.deleteError', { defaultValue: 'Could not delete block' }))
    } finally {
      setPendingDelete(null)
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t('pages.editor.blocks', { defaultValue: 'Content blocks' })}
        </h3>
        <Button size="sm" onClick={() => setPickerOpen(true)}>
          <Plus className="mr-1 h-4 w-4" />
          {t('pages.blocks.add', { defaultValue: 'Add block' })}
        </Button>
      </div>

      {sorted.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {t('pages.blocks.empty', {
            defaultValue: 'No blocks yet. Add one to start.',
          })}
        </p>
      ) : (
        <ul className="space-y-2">
          {sorted.map((block, idx) => {
            const hasThisLocale = block.translations.some((tr) => tr.locale === locale)
            const Icon = ICON_BY_TYPE[block.block_type] ?? Layers
            return (
              <li
                key={block.id}
                className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <Icon className="h-4 w-4" />
                </div>
                <Badge variant="secondary" className="uppercase">{block.block_type}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{summary(block, locale)}</p>
                  {!hasThisLocale && (
                    <p className="text-xs text-destructive">
                      {t('pages.blocks.missingTranslation', {
                        locale: locale.toUpperCase(),
                        defaultValue: 'No content for {{locale}}',
                      })}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost" size="icon-sm"
                    disabled={saving || idx === 0}
                    onClick={() => handleMove(block, 'up')}
                    aria-label={t('pages.editor.moveUp', { defaultValue: 'Move up' })}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost" size="icon-sm"
                    disabled={saving || idx === sorted.length - 1}
                    onClick={() => handleMove(block, 'down')}
                    aria-label={t('pages.editor.moveDown', { defaultValue: 'Move down' })}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost" size="icon-sm"
                    onClick={() => openEdit(block)}
                    aria-label={t('pages.editor.edit', { defaultValue: 'Edit' })}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost" size="icon-sm"
                    onClick={() => setPendingDelete(block)}
                    aria-label={t('common.delete', { defaultValue: 'Delete' })}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {target && (
        <BlockEditDialog
          target={target}
          pageId={pageId}
          locale={locale}
          onClose={editModal.closeModal}
          onSaved={(block) => {
            onBlocksChange(
              blocks.some((b) => b.id === block.id)
                ? blocks.map((b) => (b.id === block.id ? block : b))
                : [...blocks, block],
            )
          }}
        />
      )}

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('pages.blocks.pickTypeTitle', { defaultValue: 'Pick a block type' })}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {BLOCK_TYPES.map((bt) => {
              const Icon = bt.icon
              return (
                <Button
                  key={bt.type}
                  variant="outline"
                  className="justify-start"
                  onClick={() => openNew(bt.type)}
                >
                  <Icon className="mr-2 h-4 w-4" />
                  {bt.label}
                </Button>
              )
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPickerOpen(false)}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.blocks.confirmDeleteTitle', { defaultValue: 'Delete block?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.blocks.confirmDeleteDescription', {
                defaultValue: 'This will remove the block and all its translations. Cannot be undone.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>
              {t('common.delete', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
