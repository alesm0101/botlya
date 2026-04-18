import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'
import {
  createServiceCategory,
  deleteServiceCategory,
  listServiceCategories,
  updateServiceCategory,
  type ServiceCategory,
} from '@/lib/services'

export function ServiceCategoriesPage() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)

  const [categories, setCategories] = useState<ServiceCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [editingCat, setEditingCat] = useState<ServiceCategory | null>(null)
  const [editName, setEditName] = useState('')
  const [editSlug, setEditSlug] = useState('')
  const [pendingDelete, setPendingDelete] = useState<ServiceCategory | null>(null)
  const [saving, setSaving] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    listServiceCategories()
      .then((data) => { if (!cancelled) setCategories(data) })
      .catch(() => { if (!cancelled) toast.error(t('services.categories.errors.load', { defaultValue: 'Could not load categories' })) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [activeWorkspaceId, t])

  const handleCreate = async () => {
    if (!newName.trim()) return
    setSaving(true)
    try {
      const cat = await createServiceCategory(newName.trim())
      setCategories((prev) => [...prev, cat])
      setCreateOpen(false)
      setNewName('')
      toast.success(t('services.categories.toasts.created', { defaultValue: 'Category created' }))
    } catch {
      toast.error(t('services.categories.errors.create', { defaultValue: 'Could not create category' }))
    } finally {
      setSaving(false)
    }
  }

  const handleUpdate = async () => {
    if (!editingCat || !editName.trim()) return
    setSaving(true)
    try {
      const data: { name: string; slug?: string } = { name: editName.trim() }
      if (editSlug.trim() && editSlug !== editingCat.slug) data.slug = editSlug.trim()
      const updated = await updateServiceCategory(editingCat.id, data)
      setCategories((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
      setEditingCat(null)
      toast.success(t('services.categories.toasts.saved', { defaultValue: 'Category saved' }))
    } catch {
      toast.error(t('services.categories.errors.save', { defaultValue: 'Could not save category' }))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    setSaving(true)
    try {
      await deleteServiceCategory(pendingDelete.id)
      setCategories((prev) => prev.filter((c) => c.id !== pendingDelete.id))
      setPendingDelete(null)
      toast.success(t('services.categories.toasts.deleted', { defaultValue: 'Category deleted' }))
    } catch {
      toast.error(t('services.categories.errors.delete', { defaultValue: 'Could not delete category' }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-foreground">
            {t('services.categories.title', { defaultValue: 'Service Categories' })}
          </h1>
          {editAllowed && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('services.categories.new', { defaultValue: 'New category' })}
            </Button>
          )}
        </div>

        {loading ? (
          <div className="flex flex-col gap-3">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}
          </div>
        ) : categories.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-12 text-center">
            <p className="text-sm text-muted-foreground">
              {t('services.categories.empty', { defaultValue: 'No categories yet.' })}
            </p>
          </Card>
        ) : (
          <div className="flex flex-col gap-2">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3"
              >
                <div>
                  <p className="text-sm font-medium text-foreground">{cat.name}</p>
                  <p className="text-xs text-muted-foreground">{cat.slug}</p>
                </div>
                {editAllowed && (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => { setEditingCat(cat); setEditName(cat.name); setEditSlug(cat.slug) }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setPendingDelete(cat)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('services.categories.new', { defaultValue: 'New category' })}</DialogTitle>
          </DialogHeader>
          <Input
            placeholder={t('services.fields.categoryName', { defaultValue: 'Category name' })}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={saving}>
              {t('blocks.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button onClick={handleCreate} disabled={saving || !newName.trim()}>
              {t('services.editor.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit dialog */}
      <Dialog open={!!editingCat} onOpenChange={() => setEditingCat(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('services.categories.edit', { defaultValue: 'Edit category' })}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">{t('services.fields.name')}</p>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleUpdate()}
              />
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">Slug</p>
              <Input
                value={editSlug}
                onChange={(e) => setEditSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingCat(null)} disabled={saving}>
              {t('blocks.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button onClick={handleUpdate} disabled={saving || !editName.trim()}>
              {t('services.editor.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('services.categories.confirmDelete.title', { defaultValue: 'Delete category' })}</DialogTitle>
            <DialogDescription>
              {t('services.categories.confirmDelete.description', {
                defaultValue: 'Services in this category will become uncategorized.',
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={saving}>
              {t('blocks.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={saving}>
              {t('services.confirmDelete.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
