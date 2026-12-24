import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ArrowLeft, RotateCcw, Trash2 } from 'lucide-react'
import { MobileBreadcrumbBar } from '@/shared/components/Breadcrumb'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/shared/ui/alert-dialog'
import { Badge } from '@/shared/ui/badge'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'
import { Skeleton } from '@/shared/ui/skeleton'
import { getSlugConflicts, isSlugConflict, type SlugConflict } from '@/shared/lib/lifecycle'
import { canDelete } from '@/shared/lib/permissions'
import {
  listPagesTrash, permanentlyDeletePage, restorePage,
  type Page,
} from './api'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'

interface AssociationError {
  status?: number
  error?: string
  details?: {
    children?: string[]
    linked_service?: string
  }
}

function pageTitle(p: Page, defaultLocale: string): string {
  const preferred = p.translations.find((t) => t.locale === defaultLocale)
  return preferred?.title ?? p.translations[0]?.title ?? '(untitled)'
}

function relativeTime(iso: string, t: ReturnType<typeof useTranslation>['t']): string {
  const ms = Date.now() - new Date(iso).getTime()
  const days = Math.floor(ms / (1000 * 60 * 60 * 24))
  if (days < 1) return t('common.lessThanADayAgo', { defaultValue: 'less than a day ago' })
  if (days === 1) return t('common.oneDayAgo', { defaultValue: '1 day ago' })
  return t('common.daysAgo', { count: days, defaultValue: '{{count}} days ago' })
}

function daysUntilPurge(iso: string, retentionDays: number): number {
  const ms = Date.now() - new Date(iso).getTime()
  const days = Math.floor(ms / (1000 * 60 * 60 * 24))
  return Math.max(0, retentionDays - days)
}

export function PagesTrashPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  // Restore and "Delete forever" both require admin (`canDelete`) — the
  // backend enforces it via `_enforce_admin_on_object`. There's no role
  // between the two that's allowed to restore but not permanent-delete.
  const deleteAllowed = canDelete(user)
  const workspace = useActiveWorkspace()
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)
  const defaultLocale = workspace?.default_locale ?? 'es'
  const retentionDays = user?.purge_retention_days ?? 30

  const [items, setItems] = useState<Page[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingPermanent, setPendingPermanent] = useState<Page | null>(null)
  const [permanentError, setPermanentError] = useState<AssociationError | null>(null)
  const [restoreConflict, setRestoreConflict] = useState<{ page: Page; conflicts: SlugConflict[] } | null>(null)
  const [permanentConfirm, setPermanentConfirm] = useState('')
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())

  const pendingPermanentName = pendingPermanent
    ? pageTitle(pendingPermanent, defaultLocale)
    : ''
  const permanentCanProceed =
    pendingPermanent != null && permanentConfirm === pendingPermanentName

  const refetch = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setItems(await listPagesTrash())
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setLoadError(apiError.detail ?? t('pages.trash.loadError', { defaultValue: 'Could not load trash' }))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => { void refetch() }, [refetch, activeWorkspaceId])

  const markBusy = (id: string, on: boolean) =>
    setBusyIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const handleRestore = async (page: Page, override = false) => {
    markBusy(page.id, true)
    try {
      await restorePage(page.id, override)
      setItems((prev) => prev.filter((p) => p.id !== page.id))
      toast.success(t('pages.trash.restored', { defaultValue: 'Page restored' }))
    } catch (err: unknown) {
      if (isSlugConflict(err)) {
        // A translation slug was reused by live content — offer override
        // (restores with auto-suffixed slugs; live URLs never change).
        setRestoreConflict({ page, conflicts: getSlugConflicts(err) })
      } else {
        toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
      }
    } finally {
      markBusy(page.id, false)
    }
  }

  const handlePermanent = async () => {
    if (!pendingPermanent) return
    markBusy(pendingPermanent.id, true)
    try {
      await permanentlyDeletePage(pendingPermanent.id)
      setItems((prev) => prev.filter((p) => p.id !== pendingPermanent.id))
      toast.success(t('pages.trash.permanentlyDeleted', { defaultValue: 'Page permanently deleted' }))
      setPendingPermanent(null)
      setPermanentConfirm('')
    } catch (err: unknown) {
      const e = err as AssociationError
      if (e.status === 409 && e.error === 'has_associations') {
        setPermanentError(e)
      } else {
        toast.error(t('common.deleteError', { defaultValue: 'Could not delete' }))
        setPendingPermanent(null)
        setPermanentConfirm('')
      }
    } finally {
      if (pendingPermanent) markBusy(pendingPermanent.id, false)
    }
  }

  const stats = useMemo(() => ({ total: items.length }), [items])

  return (
    <div className="cmp-pages-trash-page">
      <MobileBreadcrumbBar />
      <div className="space-y-6 p-4 lg:p-6">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate('/pages')}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          {t('pages.trash.backToPages', { defaultValue: 'Back to pages' })}
        </Button>

        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t('pages.trash.title', { defaultValue: 'Pages trash' })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('pages.trash.subtitle', {
              days: retentionDays,
              defaultValue: 'Soft-deleted pages. Permanently removed after {{days}} days.',
            })}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card">
          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : loadError ? (
            <div className="p-8 text-center text-sm text-destructive">{loadError}</div>
          ) : stats.total === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t('pages.trash.empty', { defaultValue: 'Trash is empty.' })}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((p) => {
                const title = pageTitle(p, defaultLocale)
                const remaining = p.deleted_at ? daysUntilPurge(p.deleted_at, retentionDays) : 0
                // The conflict-dialog target stays busy so the row can't be
                // permanently deleted while "Restore anyway" is pending.
                const busy = busyIds.has(p.id) || restoreConflict?.page.id === p.id
                return (
                  <li key={p.id} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{title}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.deleted_at && (
                          <>
                            {t('pages.trash.deletedRelative', {
                              when: relativeTime(p.deleted_at, t),
                              defaultValue: 'Deleted {{when}}',
                            })}
                            {' · '}
                            {remaining === 0
                              ? t('pages.trash.purgeImminent', { defaultValue: 'will be purged on next run' })
                              : t('pages.trash.daysUntilPurge', {
                                  count: remaining,
                                  defaultValue: '{{count}} day(s) until permanent deletion',
                                })}
                          </>
                        )}
                      </p>
                    </div>
                    <Badge variant="outline" className="capitalize">
                      {t(`pages.status.${p.status}`, { defaultValue: p.status })}
                    </Badge>
                    {deleteAllowed && (
                      <Button
                        size="sm" variant="outline"
                        disabled={busy}
                        onClick={() => handleRestore(p)}
                      >
                        <RotateCcw className="mr-1 h-4 w-4" />
                        {t('pages.trash.restore', { defaultValue: 'Restore' })}
                      </Button>
                    )}
                    {deleteAllowed && (
                      <Button
                        size="sm" variant="destructive"
                        disabled={busy}
                        onClick={() => { setPermanentConfirm(''); setPendingPermanent(p) }}
                      >
                        <Trash2 className="mr-1 h-4 w-4" />
                        {t('pages.trash.permanent', { defaultValue: 'Delete forever' })}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <AlertDialog
        open={restoreConflict !== null}
        onOpenChange={(o) => !o && setRestoreConflict(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('translations.trash.conflictTitle', { defaultValue: 'Slug already in use' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('translations.trash.conflictDescription', {
                slugs: (restoreConflict?.conflicts ?? []).map((c) => `/${c.slug}`).join(', '),
                defaultValue:
                  'The URL {{slugs}} is now used by other content. Restoring anyway will rename the conflicting slug(s) of the restored content (e.g. "home" → "home-2"); the existing content keeps its URL.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const page = restoreConflict?.page
                setRestoreConflict(null)
                if (page) void handleRestore(page, true)
              }}
            >
              {t('translations.trash.restoreAnyway', { defaultValue: 'Restore anyway' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingPermanent !== null && !permanentError}
        onOpenChange={(o) => { if (!o) { setPendingPermanent(null); setPermanentConfirm('') } }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.trash.confirmPermanentTitle', { defaultValue: 'Permanently delete this page?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.trash.confirmPermanentDescription', {
                defaultValue: 'This cannot be undone. The page, its translations, and all its blocks will be removed from the database immediately.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingPermanent && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="page-perm-confirm">
                {t('settings.danger.confirmTypePrompt', {
                  name: pendingPermanentName,
                  defaultValue: 'Type "{{name}}" to confirm',
                })}
              </label>
              <Input
                id="page-perm-confirm"
                value={permanentConfirm}
                onChange={(e) => setPermanentConfirm(e.target.value)}
              />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handlePermanent}
              disabled={!permanentCanProceed}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {t('pages.trash.permanent', { defaultValue: 'Delete forever' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={permanentError !== null}
        onOpenChange={(o) => { if (!o) { setPermanentError(null); setPendingPermanent(null) } }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('pages.trash.blockedTitle', { defaultValue: 'Cannot permanently delete this page' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('pages.trash.blockedDescription', {
                defaultValue: 'This page cannot be permanently deleted yet:',
              })}
            </AlertDialogDescription>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {permanentError?.details?.children && (
                <li>
                  {t('pages.trash.blockedChildren', {
                    count: permanentError.details.children.length,
                    defaultValue: 'It has {{count}} live child page(s) that must be moved or deleted first.',
                  })}
                </li>
              )}
              {permanentError?.details?.linked_service && (
                <li>
                  {t('pages.trash.blockedLinkedService', {
                    defaultValue: 'A service still references this page as its landing.',
                  })}
                </li>
              )}
            </ul>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction
              onClick={() => { setPermanentError(null); setPendingPermanent(null) }}
            >
              {t('common.ok', { defaultValue: 'OK' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
