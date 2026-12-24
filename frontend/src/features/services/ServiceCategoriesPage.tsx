import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ChevronDown, ChevronUp, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { MobileBreadcrumbBar } from '@/shared/components/Breadcrumb'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/shared/ui/alert-dialog'
import { Badge } from '@/shared/ui/badge'
import { Button } from '@/shared/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu'
import { Skeleton } from '@/shared/ui/skeleton'
import { useUrlFlag } from '@/shared/hooks/useUrlFlag'
import { isCategoryInUse } from '@/shared/lib/lifecycle'
import { canDelete, canEdit } from '@/shared/lib/permissions'
import {
  deleteServiceCategory, listServiceCategories, updateServiceCategory,
  type ServiceCategory,
} from '@/shared/api/services'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'
import { ServiceCategoryDialog } from './components/ServiceCategoryDialog'

function categoryName(c: ServiceCategory, defaultLocale: string): string {
  const preferred = c.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? c.translations[0]?.name ?? ''
}
function categorySlug(c: ServiceCategory, defaultLocale: string): string {
  const preferred = c.translations.find((t) => t.locale === defaultLocale)
  return preferred?.slug ?? c.translations[0]?.slug ?? ''
}

export function ServiceCategoriesPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const deleteAllowed = canDelete(user)
  const workspace = useActiveWorkspace()
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)
  const defaultLocale = workspace?.default_locale ?? 'es'

  const [items, setItems] = useState<ServiceCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<ServiceCategory | null>(null)
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())

  const newModal = useUrlFlag('new')

  const refetch = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setItems(await listServiceCategories())
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setLoadError(apiError.detail ?? t('serviceCategories.loadError', { defaultValue: 'Could not load categories' }))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => { void refetch() }, [refetch, activeWorkspaceId])

  const handleMove = async (category: ServiceCategory, delta: -1 | 1) => {
    const sorted = items.toSorted(
      (a, b) =>
        a.order - b.order ||
        (a.created_at < b.created_at ? -1 : 1),
    )
    const idx = sorted.findIndex((c) => c.id === category.id)
    const targetIdx = idx + delta
    if (targetIdx < 0 || targetIdx >= sorted.length) return

    const reordered = [...sorted]
    ;[reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]]
    const updates = reordered.flatMap((c, i) =>
      c.order !== i ? [{ category: c, newOrder: i }] : [],
    )

    const affectedIds = new Set(updates.map((u) => u.category.id))
    setBusyIds((prev) => new Set([...prev, ...affectedIds]))
    try {
      const results = await Promise.all(
        updates.map((u) => updateServiceCategory(u.category.id, { order: u.newOrder })),
      )
      const byId = new Map(results.map((r) => [r.id, r]))
      setItems((prev) => prev.map((c) => byId.get(c.id) ?? c))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not update' }))
      void refetch()
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev)
        affectedIds.forEach((id) => next.delete(id))
        return next
      })
    }
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    try {
      await deleteServiceCategory(pendingDelete.id)
      setItems((prev) => prev.filter((c) => c.id !== pendingDelete.id))
      toast.success(t('serviceCategories.deleted', { defaultValue: 'Category deleted' }))
    } catch (err: unknown) {
      if (isCategoryInUse(err)) {
        toast.error(
          t('serviceCategories.inUse', {
            defaultValue:
              'This category has services assigned. Reassign or delete them first.',
          }),
        )
      } else {
        toast.error(t('common.deleteError', { defaultValue: 'Could not delete' }))
      }
    } finally {
      setPendingDelete(null)
    }
  }

  return (
    <div className="cmp-service-categories-page">
      <MobileBreadcrumbBar />
      <div className="p-4 lg:p-6 space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-foreground">
              {t('serviceCategories.title', { defaultValue: 'Service categories' })}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('serviceCategories.subtitle', { defaultValue: 'Group services into categories.' })}
            </p>
          </div>
          {editAllowed && (
            <Button onClick={() => newModal.openFlag()}>
              <Plus className="mr-1 h-4 w-4" />
              {t('serviceCategories.newCategory', { defaultValue: 'New category' })}
            </Button>
          )}
        </div>

        <div className="rounded-lg border border-border bg-card">
          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : loadError ? (
            <div className="p-8 text-center text-sm text-destructive">{loadError}</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t('serviceCategories.empty', { defaultValue: 'No categories yet.' })}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items
                .toSorted(
                  (a, b) =>
                    a.order - b.order ||
                    (a.created_at < b.created_at ? -1 : 1),
                )
                .map((c, idx, sorted) => {
                const name = categoryName(c, defaultLocale) || '(untitled)'
                const slug = categorySlug(c, defaultLocale)
                const isFirst = idx === 0
                const isLast = idx === sorted.length - 1
                const busy = busyIds.has(c.id)
                const sortedTranslations = c.translations.toSorted((a, b) => {
                  if (a.locale === defaultLocale) return -1
                  if (b.locale === defaultLocale) return 1
                  return a.locale.localeCompare(b.locale)
                })
                return (
                  <li
                    key={c.id}
                    className="flex items-center transition-colors hover:bg-accent/50"
                  >
                    <Link
                      to={`/services/categories/${c.id}`}
                      className="flex min-w-0 flex-1 items-center gap-3 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{name}</p>
                        {slug && (
                          <p className="truncate text-xs font-mono text-muted-foreground">/{slug}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {sortedTranslations.map((tr) => (
                          <Badge key={tr.locale} variant="outline" className="text-xs">
                            {tr.locale.toUpperCase()}
                          </Badge>
                        ))}
                      </div>
                    </Link>
                    <div className="flex shrink-0 items-center gap-1 pr-3">
                      {editAllowed && (
                        <>
                          <Button
                            variant="ghost" size="icon-sm"
                            disabled={isFirst || busy}
                            onClick={() => handleMove(c, -1)}
                            aria-label={t('serviceCategories.moveUp', { defaultValue: 'Move up' })}
                          >
                            <ChevronUp className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost" size="icon-sm"
                            disabled={isLast || busy}
                            onClick={() => handleMove(c, 1)}
                            aria-label={t('serviceCategories.moveDown', { defaultValue: 'Move down' })}
                          >
                            <ChevronDown className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      {(editAllowed || deleteAllowed) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                variant="ghost" size="icon-sm"
                                aria-label={t('common.actions', { defaultValue: 'Actions' })}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            }
                          />
                          <DropdownMenuContent align="end" sideOffset={6} className="w-44">
                            {editAllowed && (
                              <DropdownMenuItem
                                onClick={() => navigate(`/services/categories/${c.id}`)}
                              >
                                <Pencil />
                                {t('common.edit', { defaultValue: 'Edit' })}
                              </DropdownMenuItem>
                            )}
                            {deleteAllowed && (
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setPendingDelete(c)}
                              >
                                <Trash2 />
                                {t('common.delete', { defaultValue: 'Delete' })}
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {editAllowed && newModal.open && (
        <ServiceCategoryDialog
          open
          onClose={() => newModal.closeFlag()}
          mode={{ kind: 'create' }}
          defaultLocale={defaultLocale}
          onSaved={refetch}
        />
      )}

      <AlertDialog open={pendingDelete !== null} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('serviceCategories.confirmDeleteTitle', { defaultValue: 'Delete this category?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('serviceCategories.confirmDeleteDescription', {
                name: pendingDelete ? categoryName(pendingDelete, defaultLocale) : '',
                defaultValue:
                  'Delete "{{name}}"? The category can only be deleted while no service uses it — including services in the trash. This cannot be undone.',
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
