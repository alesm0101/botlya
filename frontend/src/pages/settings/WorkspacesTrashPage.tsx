import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ArrowLeft, RotateCcw, Trash2 } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { isTenantOwner } from '@/lib/permissions'
import {
  listWorkspacesTrash, permanentlyDeleteWorkspace, restoreWorkspace,
  type Workspace,
} from '@/lib/workspaces'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'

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

export function WorkspacesTrashPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const canManage = isTenantOwner(user)
  const retentionDays = user?.purge_retention_days ?? 30

  const [items, setItems] = useState<Workspace[]>([])
  const [loading, setLoading] = useState(true)
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [pendingPermanent, setPendingPermanent] = useState<Workspace | null>(null)
  const [permanentConfirm, setPermanentConfirm] = useState('')

  const refetch = useCallback(async () => {
    setLoading(true)
    try {
      setItems(await listWorkspacesTrash())
    } catch {
      toast.error(t('settings.workspacesTrash.loadError', {
        defaultValue: 'Could not load workspaces trash',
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

  const handleRestore = async (workspace: Workspace) => {
    markBusy(workspace.id, true)
    try {
      await restoreWorkspace(workspace.id)
      await fetchWorkspaces()
      setItems((prev) => prev.filter((w) => w.id !== workspace.id))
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
      setItems((prev) => prev.filter((w) => w.id !== pendingPermanent.id))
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

  if (!canManage) {
    return (
      <div className="p-6">
        <p className="text-sm text-muted-foreground">
          {t('settings.workspacesTrash.forbidden', {
            defaultValue: 'Only tenant owners can manage the workspaces trash.',
          })}
        </p>
      </div>
    )
  }

  const permanentCanProceed =
    pendingPermanent != null && permanentConfirm === pendingPermanent.name

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="space-y-6 p-4 lg:p-6">
        <Button variant="ghost" size="sm" className="-ml-2" onClick={() => navigate('/settings')}>
          <ArrowLeft className="mr-1 h-4 w-4" />
          {t('settings.workspacesTrash.backToSettings', { defaultValue: 'Back to settings' })}
        </Button>

        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t('settings.workspacesTrash.title', { defaultValue: 'Workspaces trash' })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('settings.workspacesTrash.subtitle', {
              days: retentionDays,
              defaultValue: 'Soft-deleted workspaces. Permanently removed after {{days}} days. Permanently deleting also removes all the workspace\'s content.',
            })}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-card">
          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t('settings.workspacesTrash.empty', { defaultValue: 'Trash is empty.' })}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((w) => {
                const remaining = w.deleted_at ? daysUntilPurge(w.deleted_at, retentionDays) : 0
                const busy = busyIds.has(w.id)
                return (
                  <li key={w.id} className="flex items-center gap-3 p-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate text-sm font-medium text-foreground">{w.name}</p>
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
      </div>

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
                autoFocus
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
