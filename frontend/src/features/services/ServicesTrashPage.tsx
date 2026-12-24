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
  listServicesTrash, permanentlyDeleteService, restoreService,
  type Service,
} from '@/shared/api/services'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'

interface AssociationError {
  status?: number
  error?: string
  details?: {
    future_appointments?: number
    linked_pages?: string[]
  }
}

function serviceName(s: Service, defaultLocale: string): string {
  const preferred = s.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? s.translations[0]?.name ?? '(untitled)'
}

function serviceSlug(s: Service, defaultLocale: string): string {
  const preferred = s.translations.find((t) => t.locale === defaultLocale)
  return preferred?.slug ?? s.translations[0]?.slug ?? ''
}

function formatDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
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

export function ServicesTrashPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  // Restore and "Delete forever" both require admin (`canDelete`) — see
  // note in PagesTrashPage. Backend enforces via `_enforce_admin_on_object`.
  const deleteAllowed = canDelete(user)
  const workspace = useActiveWorkspace()
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)
  const defaultLocale = workspace?.default_locale ?? 'es'

  const retentionDays = user?.purge_retention_days ?? 30

  const [items, setItems] = useState<Service[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingPermanent, setPendingPermanent] = useState<Service | null>(null)
  const [permanentError, setPermanentError] = useState<AssociationError | null>(null)
  const [restoreConflict, setRestoreConflict] = useState<{ service: Service; conflicts: SlugConflict[] } | null>(null)
  const [permanentConfirm, setPermanentConfirm] = useState('')
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())

  const pendingPermanentName = pendingPermanent
    ? serviceName(pendingPermanent, defaultLocale)
    : ''
  const permanentCanProceed =
    pendingPermanent != null && permanentConfirm === pendingPermanentName

  const refetch = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      setItems(await listServicesTrash())
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setLoadError(apiError.detail ?? t('services.trash.loadError', { defaultValue: 'Could not load trash' }))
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

  const handleRestore = async (service: Service, override = false) => {
    markBusy(service.id, true)
    try {
      await restoreService(service.id, override)
      setItems((prev) => prev.filter((s) => s.id !== service.id))
      toast.success(t('services.trash.restored', { defaultValue: 'Service restored' }))
    } catch (err: unknown) {
      if (isSlugConflict(err)) {
        // A translation slug was reused by live content — offer override
        // (restores with auto-suffixed slugs; live URLs never change).
        setRestoreConflict({ service, conflicts: getSlugConflicts(err) })
      } else {
        toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
      }
    } finally {
      markBusy(service.id, false)
    }
  }

  const handlePermanent = async () => {
    if (!pendingPermanent) return
    markBusy(pendingPermanent.id, true)
    try {
      await permanentlyDeleteService(pendingPermanent.id)
      setItems((prev) => prev.filter((s) => s.id !== pendingPermanent.id))
      toast.success(t('services.trash.permanentlyDeleted', { defaultValue: 'Service permanently deleted' }))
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
    <div className="cmp-services-trash-page">
      <MobileBreadcrumbBar />
      <div className="space-y-6 p-4 lg:p-6">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate('/services')}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          {t('services.trash.backToServices', { defaultValue: 'Back to services' })}
        </Button>

        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t('services.trash.title', { defaultValue: 'Services trash' })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('services.trash.subtitle', {
              days: retentionDays,
              defaultValue: 'Soft-deleted services. Permanently removed after {{days}} days.',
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
              {t('services.trash.empty', { defaultValue: 'Trash is empty.' })}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((s) => {
                const name = serviceName(s, defaultLocale)
                const slug = serviceSlug(s, defaultLocale)
                const remaining = s.deleted_at ? daysUntilPurge(s.deleted_at, retentionDays) : 0
                // The conflict-dialog target stays busy so the row can't be
                // permanently deleted while "Restore anyway" is pending.
                const busy = busyIds.has(s.id) || restoreConflict?.service.id === s.id
                return (
                  <li key={s.id} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-medium text-foreground">{name}</p>
                      {slug && (
                        <p className="truncate text-xs font-mono text-muted-foreground">/{slug}</p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {s.deleted_at && (
                          <>
                            {t('services.trash.deletedAt', {
                              date: formatDate(s.deleted_at, defaultLocale),
                              relative: relativeTime(s.deleted_at, t),
                              defaultValue: 'Deleted {{date}} ({{relative}})',
                            })}
                            {' · '}
                            {remaining === 0
                              ? t('services.trash.purgeImminent', { defaultValue: 'will be purged on next run' })
                              : t('services.trash.daysUntilPurge', {
                                  count: remaining,
                                  defaultValue: '{{count}} day(s) until permanent deletion',
                                })}
                          </>
                        )}
                      </p>
                    </div>
                    <Badge variant="outline" className="capitalize">
                      {t(`services.status.${s.status}`, { defaultValue: s.status })}
                    </Badge>
                    {deleteAllowed && (
                      <Button
                        size="sm" variant="outline"
                        disabled={busy}
                        onClick={() => handleRestore(s)}
                      >
                        <RotateCcw className="mr-1 h-4 w-4" />
                        {t('services.trash.restore', { defaultValue: 'Restore' })}
                      </Button>
                    )}
                    {deleteAllowed && (
                      <Button
                        size="sm" variant="destructive"
                        disabled={busy}
                        onClick={() => { setPermanentConfirm(''); setPendingPermanent(s) }}
                      >
                        <Trash2 className="mr-1 h-4 w-4" />
                        {t('services.trash.permanent', { defaultValue: 'Delete forever' })}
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
                const service = restoreConflict?.service
                setRestoreConflict(null)
                if (service) void handleRestore(service, true)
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
              {t('services.trash.confirmPermanentTitle', { defaultValue: 'Permanently delete this service?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.trash.confirmPermanentDescription', {
                defaultValue: 'This cannot be undone. The service, its translations, availabilities and past appointments will be removed from the database immediately.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingPermanent && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="svc-perm-confirm">
                {t('settings.danger.confirmTypePrompt', {
                  name: pendingPermanentName,
                  defaultValue: 'Type "{{name}}" to confirm',
                })}
              </label>
              <Input
                id="svc-perm-confirm"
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
              {t('services.trash.permanent', { defaultValue: 'Delete forever' })}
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
              {t('services.trash.blockedTitle', { defaultValue: 'Cannot permanently delete this service' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.trash.blockedDescription', {
                defaultValue: 'This service cannot be permanently deleted yet:',
              })}
            </AlertDialogDescription>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {permanentError?.details?.future_appointments && permanentError.details.future_appointments > 0 && (
                <li>
                  {t('services.trash.blockedAppointments', {
                    count: permanentError.details.future_appointments,
                    defaultValue: 'It has {{count}} pending or confirmed future appointment(s). Cancel them first.',
                  })}
                </li>
              )}
              {permanentError?.details?.linked_pages && permanentError.details.linked_pages.length > 0 && (
                <li>
                  {t('services.trash.blockedLinkedPages', {
                    count: permanentError.details.linked_pages.length,
                    defaultValue: '{{count}} live page(s) reference this service as their landing.',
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
