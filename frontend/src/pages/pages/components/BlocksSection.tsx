import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArchiveRestore, ArrowDown, ArrowUp, Calendar, HelpCircle,
  History, Image as ImageIcon, Images,
  Info, Layers, List, ListChecks, MousePointerClick, Pencil, Plus, Quote,
  Trash2, Type,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useUrlModal } from '@/hooks/useUrlModal'
import {
  deleteBlock, listBlocksTrash, restoreBlock, updateBlock,
  type BlockType, type PageBlock,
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
  canEdit: boolean
  /** Admin only — gates block restore (mirrors delete authority). */
  canRestore: boolean
  onBlocksChange: (blocks: PageBlock[]) => void
}

export function BlocksSection({ pageId, locale, blocks, canEdit, canRestore, onBlocksChange }: Props) {
  const { t } = useTranslation()
  const editModal = useUrlModal('edit-block')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<PageBlock | null>(null)
  const [pendingDisable, setPendingDisable] = useState<PageBlock | null>(null)
  const [pendingEnable, setPendingEnable] = useState<PageBlock | null>(null)
  const [saving, setSaving] = useState(false)
  const [trashedBlocks, setTrashedBlocks] = useState<PageBlock[]>([])
  const [trashKey, setTrashKey] = useState(0)

  useEffect(() => {
    // Restore is admin-only — don't fetch (or render) the trash for roles
    // that can't act on it.
    if (!canRestore) return
    let cancelled = false
    listBlocksTrash(pageId)
      .then((list) => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch result
        if (!cancelled) setTrashedBlocks(list)
      })
      .catch(() => {
        /* non-blocking section — fetch errors just keep it hidden */
      })
    return () => {
      cancelled = true
    }
  }, [pageId, canRestore, trashKey])

  const sorted = blocks.toSorted((a, b) => a.order - b.order)

  const target: BlockEditTarget | null = (() => {
    if (!canEdit || !editModal.open || !editModal.modalId) return null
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

  const patchDisabledLocales = async (block: PageBlock, nextDisabled: string[]) => {
    setSaving(true)
    try {
      const updated = await updateBlock(pageId, block.id, { disabled_locales: nextDisabled })
      onBlocksChange(blocks.map((b) => (b.id === updated.id ? updated : b)))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSaving(false)
    }
  }

  const handleToggleVisibility = (block: PageBlock, nextEnabled: boolean) => {
    const isDisabled = (block.disabled_locales ?? []).includes(locale)
    if (!nextEnabled && !isDisabled) {
      // User wants to hide → confirm with alert.
      setPendingDisable(block)
    } else if (nextEnabled && isDisabled) {
      // User wants to show → also confirm so it's clear it only affects this locale.
      setPendingEnable(block)
    }
  }

  const confirmDisable = async () => {
    if (!pendingDisable) return
    const next = Array.from(new Set([...(pendingDisable.disabled_locales ?? []), locale]))
    const block = pendingDisable
    setPendingDisable(null)
    await patchDisabledLocales(block, next)
  }

  const confirmEnable = async () => {
    if (!pendingEnable) return
    const next = (pendingEnable.disabled_locales ?? []).filter((l) => l !== locale)
    const block = pendingEnable
    setPendingEnable(null)
    await patchDisabledLocales(block, next)
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    const block = pendingDelete
    setSaving(true)
    try {
      await deleteBlock(pageId, block.id)
      onBlocksChange(blocks.filter((b) => b.id !== block.id))
      // Re-fetch instead of an optimistic prepend so the list matches the
      // server's -deleted_at ordering.
      setTrashKey((k) => k + 1)
      toast.success(t('pages.blocks.deleted', { defaultValue: 'Block deleted' }))
    } catch {
      toast.error(t('pages.blocks.deleteError', { defaultValue: 'Could not delete block' }))
    } finally {
      setPendingDelete(null)
      setSaving(false)
    }
  }

  const handleRestore = async (block: PageBlock) => {
    setSaving(true)
    try {
      const restored = await restoreBlock(pageId, block.id)
      setTrashedBlocks((prev) => prev.filter((b) => b.id !== block.id))
      // Also re-fetch: an in-flight trash fetch (e.g. kicked off by a recent
      // delete) could otherwise land late and resurrect this row in the list.
      setTrashKey((k) => k + 1)
      onBlocksChange([...blocks, restored])
      toast.success(t('pages.blocks.restored', { defaultValue: 'Block restored' }))
    } catch {
      toast.error(t('pages.blocks.restoreError', { defaultValue: 'Could not restore block' }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="cmp-blocks-section space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t('pages.editor.blocks', { defaultValue: 'Content blocks' })}
        </h3>
        {canEdit && (
          <Button size="sm" onClick={() => setPickerOpen(true)}>
            <Plus className="mr-1 h-4 w-4" />
            {t('pages.blocks.add', { defaultValue: 'Add block' })}
          </Button>
        )}
      </div>

      {sorted.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {t('pages.blocks.empty', { defaultValue: 'No blocks yet.' })}
          {canEdit && (
            <>
              {' '}
              {t('pages.blocks.emptyAddHint', { defaultValue: 'Add one to start.' })}
            </>
          )}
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
                <Badge variant="secondary" className="uppercase">
                  <Icon className="h-3.5 w-3.5" />
                  {block.block_type}
                </Badge>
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
                {canEdit && (
                  <div className="flex items-center gap-1">
                    <Switch
                      checked={!(block.disabled_locales ?? []).includes(locale)}
                      onCheckedChange={(on) => handleToggleVisibility(block, on)}
                      disabled={saving}
                      aria-label={t('pages.blocks.visibleInLocale', {
                        locale: locale.toUpperCase(),
                        defaultValue: 'Visible in {{locale}}',
                      })}
                    />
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
                )}
              </li>
            )
          })}
        </ul>
      )}

      {canRestore && trashedBlocks.length > 0 && (
        <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            {t('pages.blocks.trashTitle', { defaultValue: 'Deleted blocks' })}
          </p>
          <ul className="space-y-1.5">
            {trashedBlocks.map((block) => {
              const Icon = ICON_BY_TYPE[block.block_type] ?? Type
              const typeLabel =
                BLOCK_TYPES.find((bt) => bt.type === block.block_type)?.label
                ?? block.block_type
              return (
                <li key={block.id} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{typeLabel}</span>
                    <span className="truncate">· {summary(block, locale)}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void handleRestore(block)}
                  >
                    <ArchiveRestore className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {t('pages.blocks.restore', { defaultValue: 'Restore' })}
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {target && (
        <BlockEditDialog
          // Remount on block/locale change so all internal state initializes
          // from props once on mount (no reset effect needed).
          key={target.kind === 'edit' ? `${target.block.id}:${locale}` : `new:${target.type}:${locale}`}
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
        <DialogContent className="sm:max-w-lg flex flex-col max-h-[90vh] gap-0 p-0">
          <DialogHeader className="shrink-0 p-4 pb-3 border-b">
            <DialogTitle>{t('pages.blocks.pickTypeTitle', { defaultValue: 'Pick a block type' })}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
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
          </div>
          <DialogFooter className="!mx-0 !mb-0 shrink-0 border-t">
            <Button variant="outline" onClick={() => setPickerOpen(false)}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={pendingDisable !== null}
        onOpenChange={(open) => !open && setPendingDisable(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.blocks.confirmDisableTitle', {
                locale: locale.toUpperCase(),
                defaultValue: 'Hide this block in {{locale}}?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.blocks.confirmDisableDescription', {
                locale: locale.toUpperCase(),
                defaultValue:
                  'The block will be hidden from public {{locale}} pages. Other languages are not affected. You can re-enable it anytime.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDisable}>
              {t('pages.blocks.confirmDisableAction', { defaultValue: 'Hide' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingEnable !== null}
        onOpenChange={(open) => !open && setPendingEnable(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.blocks.confirmEnableTitle', {
                locale: locale.toUpperCase(),
                defaultValue: 'Show this block in {{locale}}?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.blocks.confirmEnableDescription', {
                locale: locale.toUpperCase(),
                defaultValue:
                  'The block will be visible on public {{locale}} pages. Visibility in other languages is not affected.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmEnable}>
              {t('pages.blocks.confirmEnableAction', { defaultValue: 'Show' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
                defaultValue:
                  'The block and its translations move to deleted blocks. You can restore it later.',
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
