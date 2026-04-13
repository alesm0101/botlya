import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Layers,
  Package,
  Pencil,
  Plus,
  ShoppingBag,
  Trash2,
  Type,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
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
  createTemplateBlock,
  deleteTemplateBlock,
  updateTemplateBlock,
  type PageTemplateBlock,
  type TemplateBlockType,
  type TemplateBlockWritable,
  type TemplateEntityType,
} from '@/lib/templates'
import { VariablePicker } from './VariablePicker'
import { cn } from '@/lib/utils'

interface Props {
  templateId: number
  entityType: TemplateEntityType
  blocks: PageTemplateBlock[]
  canEdit: boolean
  onChange: (blocks: PageTemplateBlock[]) => void
}

const BLOCK_ICONS: Record<TemplateBlockType, typeof Type> = {
  text: Type,
  image: ImageIcon,
  hero: Layers,
  gallery: Layers,
  product_info: Package,
  product_gallery: ImageIcon,
  product_list: ShoppingBag,
}

const ALL_BLOCK_TYPES: TemplateBlockType[] = [
  'text', 'image', 'hero', 'gallery', 'product_info', 'product_gallery', 'product_list',
]

function blockSummary(block: PageTemplateBlock): string {
  const c = block.content as Record<string, unknown>
  const str = (key: string) => (typeof c[key] === 'string' ? (c[key] as string).slice(0, 80) : '')
  return str('title') || str('body') || str('alt') || ''
}

export function TemplateBlockEditor({ templateId, entityType, blocks, canEdit, onChange }: Props) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<{ block: PageTemplateBlock | null; type: TemplateBlockType } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PageTemplateBlock | null>(null)
  const [saving, setSaving] = useState(false)

  // Local form state for the block being edited
  const [formContent, setFormContent] = useState<Record<string, string>>({})
  const [formImage, setFormImage] = useState<File | null>(null)

  const sortedBlocks = [...blocks].sort((a, b) => a.order - b.order)

  const openEditor = (block: PageTemplateBlock | null, type: TemplateBlockType) => {
    const content = (block?.content ?? {}) as Record<string, unknown>
    const flat: Record<string, string> = {}
    for (const [k, v] of Object.entries(content)) {
      flat[k] = typeof v === 'string' ? v : JSON.stringify(v)
    }
    setFormContent(flat)
    setFormImage(null)
    setEditing({ block, type })
  }

  const handleSave = async () => {
    if (!editing) return
    setSaving(true)
    try {
      const data: TemplateBlockWritable = {
        block_type: editing.type,
        content: { ...formContent },
        order: editing.block?.order ?? sortedBlocks.length,
      }
      if (editing.block) {
        const updated = await updateTemplateBlock(templateId, editing.block.id, data, formImage)
        onChange(blocks.map((b) => (b.id === updated.id ? updated : b)))
        toast.success(t('templates.toasts.blockSaved'))
      } else {
        const created = await createTemplateBlock(templateId, data, formImage)
        onChange([...blocks, created])
        toast.success(t('templates.toasts.blockCreated'))
      }
      setEditing(null)
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('templates.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleMove = async (block: PageTemplateBlock, direction: 'up' | 'down') => {
    const idx = sortedBlocks.findIndex((b) => b.id === block.id)
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    if (swapIdx < 0 || swapIdx >= sortedBlocks.length) return
    const other = sortedBlocks[swapIdx]
    setSaving(true)
    try {
      const [a, b] = await Promise.all([
        updateTemplateBlock(templateId, block.id, { order: other.order }),
        updateTemplateBlock(templateId, other.id, { order: block.order }),
      ])
      onChange(blocks.map((blk) => (blk.id === a.id ? a : blk.id === b.id ? b : blk)))
      toast.success(t('templates.toasts.reordered'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('templates.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    setSaving(true)
    try {
      await deleteTemplateBlock(templateId, pendingDelete.id)
      onChange(blocks.filter((b) => b.id !== pendingDelete.id))
      setPendingDelete(null)
      toast.success(t('templates.toasts.blockDeleted'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('templates.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  const handleInsertVariable = (variable: string) => {
    // Insert into the last focused field or the first text field
    const firstTextKey = Object.keys(formContent).find((k) => k === 'body' || k === 'title') ?? Object.keys(formContent)[0]
    if (firstTextKey) {
      setFormContent((prev) => ({
        ...prev,
        [firstTextKey]: (prev[firstTextKey] ?? '') + variable,
      }))
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-white p-6 ring-1 ring-slate-200">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">
          {t('templates.editor.blocks')}
        </h2>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  {t('templates.blocks.add')}
                </Button>
              }
            />
            <DropdownMenuContent align="end" sideOffset={6} className="w-48">
              <DropdownMenuGroup>
                {ALL_BLOCK_TYPES.map((type) => {
                  const Icon = BLOCK_ICONS[type]
                  return (
                    <DropdownMenuItem key={type} onClick={() => openEditor(null, type)}>
                      <Icon />
                      {t(`templates.blocks.types.${type}`)}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {sortedBlocks.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-400">
          {t('templates.blocks.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sortedBlocks.map((block, idx) => {
            const Icon = BLOCK_ICONS[block.block_type]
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
                    <Badge variant="secondary" className={cn('uppercase')}>
                      {t(`templates.blocks.types.${block.block_type}`)}
                    </Badge>
                    <p className="truncate text-sm text-slate-700">{blockSummary(block) || '—'}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {canEdit && (
                    <>
                      <Button variant="ghost" size="icon-sm" disabled={idx === 0 || saving} onClick={() => handleMove(block, 'up')}>
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" disabled={idx === sortedBlocks.length - 1 || saving} onClick={() => handleMove(block, 'down')}>
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => openEditor(block, block.block_type)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => setPendingDelete(block)}>
                        <Trash2 className="h-4 w-4 text-rose-500" />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {/* Block editor dialog */}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden sm:max-w-lg">
          <DialogHeader className="shrink-0 px-4 pt-4">
            <DialogTitle>
              {editing?.block
                ? t('templates.blocks.editTitle', { type: t(`templates.blocks.types.${editing.type}`) })
                : t('templates.blocks.newTitle', { type: t(`templates.blocks.types.${editing?.type ?? 'text'}`) })}
            </DialogTitle>
            <DialogDescription>{t('templates.blocks.editDescription')}</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
            <VariablePicker entityType={entityType} onInsert={handleInsertVariable} />

            {/* Generic content fields */}
            {editing && ['text', 'hero'].includes(editing.type) && (
              <>
                {editing.type === 'hero' && (
                  <div className="grid gap-2">
                    <Label>{t('templates.blocks.fields.title')}</Label>
                    <Input
                      value={formContent.title ?? ''}
                      onChange={(e) => setFormContent((p) => ({ ...p, title: e.target.value }))}
                      placeholder="{{product.name}}"
                    />
                  </div>
                )}
                <div className="grid gap-2">
                  <Label>{t('templates.blocks.fields.body')}</Label>
                  <Textarea
                    rows={6}
                    value={formContent.body ?? ''}
                    onChange={(e) => setFormContent((p) => ({ ...p, body: e.target.value }))}
                    placeholder="{{product.description}}"
                  />
                </div>
              </>
            )}

            {editing && editing.type === 'image' && (
              <>
                <div className="grid gap-2">
                  <Label>{t('templates.blocks.fields.image')}</Label>
                  <Input type="file" accept="image/*" onChange={(e) => setFormImage(e.target.files?.[0] ?? null)} />
                </div>
                <div className="grid gap-2">
                  <Label>{t('templates.blocks.fields.alt')}</Label>
                  <Input
                    value={formContent.alt ?? ''}
                    onChange={(e) => setFormContent((p) => ({ ...p, alt: e.target.value }))}
                  />
                </div>
              </>
            )}

            {editing && editing.type === 'gallery' && (
              <div className="grid gap-2">
                <Label>{t('templates.blocks.fields.galleryImages')}</Label>
                <Textarea
                  rows={6}
                  value={formContent.images ?? ''}
                  onChange={(e) => setFormContent((p) => ({ ...p, images: e.target.value }))}
                  placeholder="{{product.images}}"
                />
              </div>
            )}

            {editing && editing.type === 'product_info' && (
              <div className="grid gap-2">
                <Label>{t('templates.blocks.fields.productInfoFields')}</Label>
                <Input
                  value={formContent.fields ?? 'price,stock,category'}
                  onChange={(e) => setFormContent((p) => ({ ...p, fields: e.target.value }))}
                  placeholder="price,stock,category"
                />
                <p className="text-xs text-slate-500">{t('templates.blocks.fields.productInfoHint')}</p>
              </div>
            )}

            {editing && editing.type === 'product_gallery' && (
              <div className="grid gap-2">
                <Label>{t('templates.blocks.fields.layout')}</Label>
                <Input
                  value={formContent.layout ?? 'grid'}
                  onChange={(e) => setFormContent((p) => ({ ...p, layout: e.target.value }))}
                  placeholder="grid | carousel"
                />
              </div>
            )}

            {editing && editing.type === 'product_list' && (
              <>
                <div className="grid gap-2">
                  <Label>{t('templates.blocks.fields.mode')}</Label>
                  <Input
                    value={formContent.mode ?? 'category'}
                    onChange={(e) => setFormContent((p) => ({ ...p, mode: e.target.value }))}
                    placeholder="category | all | related"
                  />
                </div>
                <div className="grid gap-2">
                  <Label>{t('templates.blocks.fields.limit')}</Label>
                  <Input
                    type="number"
                    value={formContent.limit ?? '6'}
                    onChange={(e) => setFormContent((p) => ({ ...p, limit: e.target.value }))}
                  />
                </div>
                <div className="grid gap-2">
                  <Label>{t('templates.blocks.fields.layout')}</Label>
                  <Input
                    value={formContent.layout ?? 'grid'}
                    onChange={(e) => setFormContent((p) => ({ ...p, layout: e.target.value }))}
                    placeholder="grid | carousel"
                  />
                </div>
              </>
            )}
          </div>
          <DialogFooter className="shrink-0 border-t border-slate-100 px-4 pb-4 pt-3">
            <Button variant="outline" onClick={() => setEditing(null)} disabled={saving}>
              {t('pages.editor.cancel')}
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? t('pages.editor.saving') : t('pages.editor.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!pendingDelete} onOpenChange={(v) => !v && setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('templates.blocks.confirmDeleteTitle')}</DialogTitle>
            <DialogDescription>{t('templates.blocks.confirmDeleteDescription')}</DialogDescription>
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
