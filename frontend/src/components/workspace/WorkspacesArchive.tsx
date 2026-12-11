import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Pause, Play, RotateCcw, Trash2 } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  listInactiveWorkspaces, listWorkspacesTrash, permanentlyDeleteWorkspace,
  restoreWorkspace, updateWorkspace, type Workspace,
} from '@/lib/workspaces'
import { isPlatformStaff } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { useActiveTenantId, useWorkspaceStore } from '@/stores/workspace'

function formatDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
}

function daysUntilPurge(iso: string, retentionDays: number): number {
  const ms = Date.now() - new Date(iso).getTime()
  const days = Math.floor(ms / (1000 * 60 * 60 * 24))
  return Math.max(0, retentionDays - days)
}

/**
 * Two sections rendered side-by-side: inactive (paused) workspaces with a
 * Reactivate button, and trashed (soft-deleted) workspaces with Restore +
 * Delete-forever buttons. Designed to live inside a tab on /settings.
 */
export function WorkspacesArchive() {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const retentionDays = user?.purge_retention_days ?? 30
  // Staff with no tenant context land here in god-mode and the API returns
  // workspaces across every tenant. Surface the tenant per row so they can
  // tell rows apart; tenant-bound users see a single tenant so the badge
  // would be redundant noise.
  // The archive is scoped to the tenant being viewed; staff with no tenant
  // picked (no active workspace, no membership) see every tenant's rows,
  // so label each row's tenant there.
  const activeTenantId = useActiveTenantId()
  const showTenantBadge = isPlatformStaff(user) && activeTenantId == null

  const [trashed, setTrashed] = useState<Workspace[]>([])
  const [inactive, setInactive] = useState<Workspace[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [pendingPermanent, setPendingPermanent] = useState<Workspace | null>(null)
  const [permanentConfirm, setPermanentConfirm] = useState('')

  const refetch = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [trash, inact] = await Promise.all([
        listWorkspacesTrash(),
        listInactiveWorkspaces(),
      ])
      setTrashed(trash)
      setInactive(inact)
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setLoadError(apiError.detail ?? t('settings.workspacesTrash.loadError', {
        defaultValue: 'Could not load archived workspaces',
      }))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => { void refetch() }, [refetch])

  const markBusy = (id: string, on: boolean) =>
    setBusyIds((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const handleReactivate = async (workspace: Workspace) => {
    markBusy(workspace.id, true)
    try {
      await updateWorkspace(workspace.id, { active: true })
      await fetchWorkspaces()
      setInactive((prev) => prev.filter((w) => w.id !== workspace.id))
      toast.success(t('settings.workspacesTrash.reactivated', {
        name: workspace.name,
        defaultValue: 'Workspace {{name}} reactivated',
      }))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      markBusy(workspace.id, false)
    }
  }

  const handleRestore = async (workspace: Workspace) => {
    markBusy(workspace.id, true)
    try {
      await restoreWorkspace(workspace.id)
      await fetchWorkspaces()
      setTrashed((prev) => prev.filter((w) => w.id !== workspace.id))
      toast.success(t('settings.workspacesTrash.restored', {
        name: workspace.name,
        defaultValue: 'Workspace {{name}} restored',
      }))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      markBusy(workspace.id, false)
    }
  }

  const handlePermanent = async () => {
    if (!pendingPermanent) return
    markBusy(pendingPermanent.id, true)
    try {
      await permanentlyDeleteWorkspace(pendingPermanent.id)
      setTrashed((prev) => prev.filter((w) => w.id !== pendingPermanent.id))
      toast.success(t('settings.workspacesTrash.permanentlyDeleted', {
        name: pendingPermanent.name,
        defaultValue: 'Workspace {{name}} permanently deleted',
      }))
      setPendingPermanent(null)
      setPermanentConfirm('')
    } catch {
      toast.error(t('common.deleteError', { defaultValue: 'Could not delete' }))
    } finally {
      if (pendingPermanent) markBusy(pendingPermanent.id, false)
    }
  }

  // Type-name confirmation is a safety net for an irreversible operation
  // (full DB wipe of the workspace's content). Apply it uniformly: a staff
  // god-mode session is exactly when accidental clicks are most damaging,
  // so the typing barrier protects them too.
  const permanentCanProceed =
    pendingPermanent != null && permanentConfirm === pendingPermanent.name

  return (
    <div className="cmp-workspaces-archive space-y-6">
      <p className="text-sm text-muted-foreground">
        {t('settings.workspacesTrash.subtitle', {
          days: retentionDays,
          defaultValue: 'Manage paused (inactive) and trashed workspaces. Inactive ones can be reactivated anytime; trashed ones are purged permanently after {{days}} days.',
        })}
      </p>

      {loadError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {loadError}
        </div>
      )}

      {/* When the API fails to load, hide both lists — the destructive
          banner above already explains why the page is empty. */}
      {!loadError && (<>

      {/* Inactive workspaces — paused, no expiry */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Pause className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {t('settings.workspacesTrash.inactiveSection', { defaultValue: 'Inactive (paused)' })}
          </h2>
        </div>
        <div className="rounded-lg border border-border bg-card">
          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12" />
            </div>
          ) : inactive.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {t('settings.workspacesTrash.inactiveEmpty', {
                defaultValue: 'No inactive workspaces.',
              })}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {inactive.map((w) => {
                const busy = busyIds.has(w.id)
                return (
                  <li key={w.id} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-foreground">{w.name}</p>
                        {showTenantBadge && (
                          <Badge variant="secondary" className="text-xs font-normal">
                            {w.tenant_name || w.tenant_slug}
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-xs font-mono text-muted-foreground">/{w.slug}</p>
                      <p className="text-xs text-muted-foreground">
                        {t('settings.workspacesTrash.deactivatedAt', {
                          date: formatDate(w.updated_at, i18n.language),
                          defaultValue: 'Last updated {{date}}',
                        })}
                      </p>
                    </div>
                    <Button
                      size="sm" variant="outline"
                      disabled={busy}
                      onClick={() => handleReactivate(w)}
                    >
                      <Play className="mr-1 h-4 w-4" />
                      {t('settings.workspacesTrash.reactivate', { defaultValue: 'Reactivate' })}
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Trash — soft-deleted, will be purged */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Trash2 className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {t('settings.workspacesTrash.trashSection', { defaultValue: 'Trash' })}
          </h2>
        </div>
        <div className="rounded-lg border border-border bg-card">
          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12" />
            </div>
          ) : trashed.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {t('settings.workspacesTrash.empty', { defaultValue: 'Trash is empty.' })}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {trashed.map((w) => {
                const remaining = w.deleted_at ? daysUntilPurge(w.deleted_at, retentionDays) : 0
                const busy = busyIds.has(w.id)
                return (
                  <li key={w.id} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-medium text-foreground">{w.name}</p>
                        {showTenantBadge && (
                          <Badge variant="secondary" className="text-xs font-normal">
                            {w.tenant_name || w.tenant_slug}
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-xs font-mono text-muted-foreground">/{w.slug}</p>
                      <p className="text-xs text-muted-foreground">
                        {w.deleted_at && (
                          <>
                            {t('settings.workspacesTrash.deletedAt', {
                              date: formatDate(w.deleted_at, i18n.language),
                              defaultValue: 'Deleted {{date}}',
                            })}
                            {' · '}
                            {remaining === 0
                              ? t('settings.workspacesTrash.purgeImminent', {
                                  defaultValue: 'will be purged on next run',
                                })
                              : t('settings.workspacesTrash.daysUntilPurge', {
                                  count: remaining,
                                  defaultValue: '{{count}} day(s) until permanent deletion',
                                })}
                          </>
                        )}
                      </p>
                    </div>
                    <Button
                      size="sm" variant="outline"
                      disabled={busy}
                      onClick={() => handleRestore(w)}
                    >
                      <RotateCcw className="mr-1 h-4 w-4" />
                      {t('settings.workspacesTrash.restore', { defaultValue: 'Restore' })}
                    </Button>
                    <Button
                      size="sm" variant="destructive"
                      disabled={busy}
                      onClick={() => { setPermanentConfirm(''); setPendingPermanent(w) }}
                    >
                      <Trash2 className="mr-1 h-4 w-4" />
                      {t('settings.workspacesTrash.permanent', { defaultValue: 'Delete forever' })}
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>

      </>)}

      <AlertDialog
        open={pendingPermanent !== null}
        onOpenChange={(o) => { if (!o) { setPendingPermanent(null); setPermanentConfirm('') } }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.workspacesTrash.confirmPermanentTitle', {
                defaultValue: 'Permanently delete this workspace?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.workspacesTrash.confirmPermanentDescription', {
                defaultValue: 'This cannot be undone. ALL the workspace\'s content (pages, services, products, posts, memberships, API keys, audit log refs) will be removed from the database immediately.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingPermanent && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="ws-perm-confirm">
                {t('settings.danger.confirmTypePrompt', {
                  name: pendingPermanent.name,
                  defaultValue: 'Type "{{name}}" to confirm',
                })}
              </label>
              <Input
                id="ws-perm-confirm"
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
              {t('settings.workspacesTrash.permanent', { defaultValue: 'Delete forever' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
