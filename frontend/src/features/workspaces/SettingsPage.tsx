import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { AlertTriangle, Building2, Check, Copy, Globe, Pencil, Plus, Settings, ShieldCheck, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/shared/ui/alert-dialog'
import { Badge } from '@/shared/ui/badge'
import { Button } from '@/shared/ui/button'
import { Card } from '@/shared/ui/card'
import { Input } from '@/shared/ui/input'
import { Switch } from '@/shared/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs'
import { WorkspacesArchive } from './components/WorkspacesArchive'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip'
import { MobileBreadcrumbBar } from '@/shared/components/Breadcrumb'
import { useUrlModal } from '@/shared/hooks/useUrlModal'
import { canManageWorkspace, isTenantOwner } from '@/shared/lib/permissions'
import { deleteWorkspace, updateWorkspace } from '@/shared/api/workspaces'
import { fetchMe } from '@/shared/api/auth'
import { updateTenantRequire2fa } from '@/shared/api/twoFactor'
import { isStepUpCancelled, useStepUp } from '@/shared/hooks/useStepUp'
import { localizedErrorOr } from '@/shared/api/client'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'

const ALL_LOCALES = [
  { code: 'es', label: 'Español' },
  { code: 'ca', label: 'Català' },
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
]

export function SettingsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const workspace = useActiveWorkspace()
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace)
  const setActiveId = useWorkspaceStore((s) => s.setActiveId)
  const switchWorkspace = useWorkspaceStore((s) => s.switchWorkspace)
  const setPendingSetup = useWorkspaceStore((s) => s.setPendingSetup)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const canDeleteWorkspace = isTenantOwner(user)
  const manageAllowed = canManageWorkspace(user)

  const [searchParams, setSearchParams] = useSearchParams()
  // The Platform tab is only visible to tenant owners + staff. Anyone
  // else who lands on `/settings?tab=platform` (via a bookmark, shared
  // link, or manual URL edit) is silently forced back to the workspace
  // tab — and the URL is rewritten so the bad query param doesn't
  // linger in their history.
  const showPlatformTab = canDeleteWorkspace
  const rawTab = searchParams.get('tab')
  const tab = rawTab === 'platform' && showPlatformTab ? 'platform' : 'workspace'
  useEffect(() => {
    if (rawTab === 'platform' && !showPlatformTab) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('tab')
        return next
      }, { replace: true })
    }
  }, [rawTab, showPlatformTab, setSearchParams])
  const setTab = useCallback((value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value === 'workspace') next.delete('tab')
      else next.set('tab', value)
      return next
    })
  }, [setSearchParams])

  // Refresh just the active workspace on mount so `locales_with_content`
  // reflects any translations created elsewhere — otherwise the per-locale
  // removal guard would use stale data until a full page reload.
  const activeWorkspaceId = workspace?.id
  useEffect(() => {
    if (activeWorkspaceId) void refreshWorkspace(activeWorkspaceId)
  }, [activeWorkspaceId, refreshWorkspace])

  const [supported, setSupported] = useState<string[]>([])
  const [defaultLocale, setDefaultLocale] = useState('es')
  const [initialized, setInitialized] = useState(false)
  const [savingLocales, setSavingLocales] = useState(false)
  const [pendingDefault, setPendingDefault] = useState<string | null>(null)
  const [togglingActive, setTogglingActive] = useState(false)
  const editModal = useUrlModal('edit-workspace')
  const [pendingDeactivate, setPendingDeactivate] = useState<{ id: string; name: string } | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmName, setDeleteConfirmName] = useState('')
  const [deleting, setDeleting] = useState(false)

  if (workspace && !initialized) {
    const raw = (workspace.supported_locales ?? []).filter(Boolean)
    if (workspace.default_locale && !raw.includes(workspace.default_locale)) {
      raw.unshift(workspace.default_locale)
    }
    setSupported(raw)
    setDefaultLocale(workspace.default_locale ?? 'es')
    setInitialized(true)
  }

  if (!workspace) return null

  // Another active workspace of the SAME tenant (staff see every tenant's
  // workspaces): where the user lands after deactivating / deleting this one.
  const otherActive = workspaces.find((w) => w.id !== workspace.id && w.active && w.tenant === workspace.tenant)

  /** Land in `target` — activated server-side like every other switch — or,
   *  with no target, clear the local selection (staff get "Pick a tenant"). */
  const landIn = async (target: { id: string; name: string } | null): Promise<'landed' | 'pending2fa' | 'none' | 'failed'> => {
    if (target == null) {
      setActiveId(null)
      return 'none'
    }
    try {
      const result = await switchWorkspace(target.id)
      if (result.kind === 'requires_2fa_setup') {
        // Nothing active until enrollment completes: don't keep pointing at
        // the workspace that was just deactivated / deleted.
        setActiveId(null)
        setPendingSetup({ setupToken: result.setup_token, targetWorkspaceId: target.id, targetName: target.name })
        return 'pending2fa'
      }
      return 'landed'
    } catch {
      setActiveId(null)
      return 'failed'
    }
  }

  /** The deactivate / delete itself succeeded: say so, plus how landing
   *  went — judged AFTER the list reload, which may have auto-activated a
   *  workspace or switched to the retry state on its own. */
  const reportLanding = (landing: 'landed' | 'pending2fa' | 'none' | 'failed', target: { name: string } | null) => {
    if (landing === 'pending2fa') toast.message(t('workspace.toasts.landingNeeds2fa', { name: target?.name ?? '' }))
    if (landing === 'failed') {
      const { activeId, activationFailed } = useWorkspaceStore.getState()
      if (activeId == null && !activationFailed) toast.error(t('workspace.toasts.landingFailed'))
    }
  }

  const availableToAdd = ALL_LOCALES.filter((l) => !supported.includes(l.code))

  const persistLocales = async (nextSupported: string[], nextDefault: string) => {
    // Snapshot for rollback if the optimistic update is rejected by the backend.
    const prevSupported = supported
    const prevDefault = defaultLocale
    setSavingLocales(true)
    try {
      await updateWorkspace(workspace.id, {
        supported_locales: nextSupported,
        default_locale: nextDefault,
      })
      await refreshWorkspace(workspace.id)
      toast.success(t('settings.toasts.saved', { defaultValue: 'Settings saved' }))
    } catch (err) {
      setSupported(prevSupported)
      setDefaultLocale(prevDefault)
      // The rejection may be because content now exists in a locale we tried
      // to drop (e.g. another user created a page in it while this tab was
      // open) — refresh so `locales_with_content` and the tooltip update.
      await refreshWorkspace(workspace.id)
      const apiErr = err as { supported_locales?: string; default_locale?: string }
      const localeError = apiErr.supported_locales ?? apiErr.default_locale
      toast.error(
        localeError
          ? t('settings.languages.removeRejected', {
              defaultValue: 'Could not update languages — one of them is now in use or is the default.',
            })
          : t('settings.toasts.error', { defaultValue: 'Could not save settings' }),
      )
    } finally {
      setSavingLocales(false)
    }
  }

  const handleAddLocale = (code: string) => {
    if (!supported.includes(code)) {
      const next = [...supported, code]
      const nextDefault = next.length === 1 ? code : defaultLocale
      setSupported(next)
      setDefaultLocale(nextDefault)
      void persistLocales(next, nextDefault)
    }
  }

  const localeRemovalBlock = (code: string): string | null => {
    if (supported.length <= 1) {
      return t('settings.languages.minOne', { defaultValue: 'You need at least one language.' })
    }
    if (code === defaultLocale) {
      return t('settings.languages.isDefault', {
        defaultValue: 'Change the default language before removing this one.',
      })
    }
    if ((workspace.locales_with_content ?? []).includes(code)) {
      return t('settings.languages.hasContent', {
        defaultValue: 'You cannot remove a language that has content.',
      })
    }
    return null
  }

  const handleRemoveLocale = (code: string) => {
    if (localeRemovalBlock(code)) return
    const next = supported.filter((l) => l !== code)
    const nextDefault = defaultLocale === code && next.length > 0 ? next[0] : defaultLocale
    setSupported(next)
    setDefaultLocale(nextDefault)
    void persistLocales(next, nextDefault)
  }

  const handleDefaultLocaleChange = (value: string | null) => {
    if (!value || value === defaultLocale) return
    setPendingDefault(value)
  }

  const confirmDefaultLocale = () => {
    if (!pendingDefault) return
    const next = pendingDefault
    setPendingDefault(null)
    setDefaultLocale(next)
    void persistLocales(supported, next)
  }

  const handleToggleActive = (next: boolean) => {
    if (next) {
      void persistActive(true, null)
      return
    }
    if (!otherActive) {
      toast.error(t('settings.general.lastActiveBlocked', {
        defaultValue: 'You cannot deactivate your only active workspace.',
      }))
      return
    }
    setPendingDeactivate({ id: otherActive.id, name: otherActive.name })
  }

  const persistActive = async (nextActive: boolean, nextLanding: { id: string; name: string } | null) => {
    setTogglingActive(true)
    try {
      try {
        await updateWorkspace(workspace.id, { active: nextActive })
      } catch (err: unknown) {
        toast.error(localizedErrorOr(err, t('settings.toasts.error', { defaultValue: 'Could not save settings' })))
        return
      }
      if (nextActive) {
        try {
          setUser(await fetchMe())
        } catch { /* refreshed on the next load */ }
        await fetchWorkspaces()
        toast.success(t('settings.general.activatedToast', { defaultValue: 'Workspace activated' }))
        return
      }
      // Deactivated (that part succeeded): land in another workspace of the
      // same tenant, reported on its own.
      const landing = await landIn(nextLanding)
      await fetchWorkspaces()
      setPendingDeactivate(null)
      toast.success(landing === 'landed'
        ? t('settings.general.deactivatedToast', { next: nextLanding?.name ?? '', defaultValue: 'Workspace deactivated. Switched to {{next}}.' })
        : t('settings.general.deactivatedOnlyToast'))
      reportLanding(landing, nextLanding)
      void navigate('/')
    } finally {
      setTogglingActive(false)
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      try {
        await deleteWorkspace(workspace.id)
      } catch (err: unknown) {
        toast.error(localizedErrorOr(err, t('settings.danger.deleteError', { defaultValue: 'Could not delete the workspace' })))
        return
      }
      // Deleted (that part succeeded): land elsewhere, reported on its own.
      const target = otherActive ?? null
      const landing = await landIn(target)
      await fetchWorkspaces()
      setDeleteOpen(false)
      toast.success(t('settings.danger.deletedToast', {
        name: workspace.name,
        defaultValue: 'Workspace {{name}} moved to trash',
      }))
      reportLanding(landing, target)
      void navigate('/')
    } finally {
      setDeleting(false)
    }
  }

  const deleteCanProceed = deleteConfirmName === workspace.name

  return (
    <div className="cmp-settings-page">
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">
              {t('settings.title', { defaultValue: 'Configuration' })}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('settings.subtitle', {
                defaultValue: 'Workspace settings, archived workspaces, and tenant-wide configuration.',
              })}
            </p>
          </div>
          {user?.tenant_public_id && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">
                {t('settings.tenant.customerNumber', { defaultValue: 'Customer number' })}:
              </span>
              <Badge
                variant="secondary"
                className="cursor-pointer gap-1.5 bg-indigo-50 font-mono text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(user.tenant_public_id!)
                    toast.success(t('settings.tenant.customerNumberCopied', { defaultValue: 'Customer number copied' }))
                  } catch {
                    toast.error(t('common.saveError', { defaultValue: 'Could not copy' }))
                  }
                }}
                title={t('settings.tenant.customerNumberHint', { defaultValue: 'Tenant-level identifier for billing and support.' })}
                aria-label={t('settings.tenant.customerNumberCopy', { defaultValue: 'Copy customer number' })}
              >
                {user.tenant_public_id}
                <Copy className="h-3 w-3 opacity-70" />
              </Badge>
            </div>
          )}
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList variant="line" className="border-b border-border">
            <TabsTrigger value="workspace">
              <Settings className="h-4 w-4" />
              {t('settings.tabs.workspace', {
                name: workspace.name,
                defaultValue: 'Workspace · {{name}}',
              })}
            </TabsTrigger>
            {showPlatformTab && (
              <TabsTrigger value="platform">
                <Building2 className="h-4 w-4" />
                {t('settings.tabs.platform', { defaultValue: 'Platform' })}
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="workspace" className="mt-6 flex flex-col gap-6">

        <Card className="gap-6 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
              <Settings className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-foreground">
                {t('settings.general.title', { defaultValue: 'General' })}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t('settings.general.description', { defaultValue: 'Workspace name and visibility.' })}
              </p>
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-4">
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t('settings.general.identityLabel', { defaultValue: 'Workspace identity' })}
              </p>
              <p className="truncate text-sm font-medium text-foreground">{workspace.name}</p>
              <p className="truncate text-xs font-mono text-muted-foreground">/{workspace.slug}</p>
            </div>
            {manageAllowed && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => editModal.openModal({ modalId: workspace.id })}
              >
                <Pencil className="mr-1 h-4 w-4" />
                {t('settings.general.edit', { defaultValue: 'Edit' })}
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">
                {t('settings.general.activeLabel', { defaultValue: 'Active' })}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('settings.general.activeHint', {
                  defaultValue: 'When off, the workspace is hidden from the workspace switcher and the public site returns 404. Content is preserved and the toggle is reversible.',
                })}
              </p>
            </div>
            <Switch
              checked={workspace.active}
              onCheckedChange={handleToggleActive}
              disabled={togglingActive || !manageAllowed}
              aria-label={t('settings.general.activeLabel', { defaultValue: 'Active' })}
            />
          </div>
        </Card>

        <Card className="gap-6 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50">
              <Globe className="h-5 w-5 text-indigo-500" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">
                {t('settings.languages.title', { defaultValue: 'Languages' })}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t('settings.languages.description', { defaultValue: 'Configure which languages are available for content in this workspace.' })}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-foreground">
                {t('settings.languages.supported', { defaultValue: 'Supported languages' })}
              </p>
              <div className="flex items-center gap-2">
                {supported.flatMap((code) => {
                  if (!code) return []
                  const locale = ALL_LOCALES.find((l) => l.code === code)
                  return [(
                    <Badge key={code} variant="secondary" className="gap-1.5 py-1.5 pl-3 pr-1.5">
                      {locale?.label ?? code.toUpperCase()}
                      {code === defaultLocale && (
                        <Check className="h-3 w-3 text-emerald-500" />
                      )}
                      {manageAllowed && (() => {
                        const blockReason = localeRemovalBlock(code)
                        const removeButton = (
                          <button
                            type="button"
                            className="ml-1 rounded-full p-0.5 enabled:hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={() => handleRemoveLocale(code)}
                            disabled={!!blockReason || savingLocales}
                            aria-label={t('settings.languages.removeLocale', { locale: locale?.label ?? code.toUpperCase() })}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )
                        if (!blockReason) return removeButton
                        return (
                          <Tooltip>
                            <TooltipTrigger
                              render={<span className="inline-flex">{removeButton}</span>}
                            />
                            <TooltipContent>{blockReason}</TooltipContent>
                          </Tooltip>
                        )
                      })()}
                    </Badge>
                  )]
                })}
                {manageAllowed && availableToAdd.length > 0 && (
                  <Select onValueChange={(value: string | null) => { if (value) handleAddLocale(value) }}>
                    <SelectTrigger className="h-8 w-auto gap-1 border-dashed px-2 text-xs">
                      <Plus className="h-3 w-3" />
                      <SelectValue placeholder={t('settings.languages.add', { defaultValue: 'Add' })} />
                    </SelectTrigger>
                    <SelectContent>
                      {availableToAdd.map((l) => (
                        <SelectItem key={l.code} value={l.code}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>

            {supported.length >= 1 && (
              <div>
                <p className="mb-2 text-sm font-medium text-foreground">
                  {t('settings.languages.default', { defaultValue: 'Default language' })}
                </p>
                <Select
                  value={defaultLocale}
                  items={supported.map((code) => ({
                    value: code,
                    label: ALL_LOCALES.find((l) => l.code === code)?.label ?? code.toUpperCase(),
                  }))}
                  onValueChange={handleDefaultLocaleChange}
                  disabled={!manageAllowed || savingLocales || supported.length < 2}
                >
                  <SelectTrigger className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {supported.flatMap((code) => {
                      if (!code) return []
                      const locale = ALL_LOCALES.find((l) => l.code === code)
                      return [(
                        <SelectItem key={code} value={code}>
                          {locale?.label ?? code.toUpperCase()}
                        </SelectItem>
                      )]
                    })}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t('settings.languages.defaultHint', { defaultValue: 'Content lists will show this language by default.' })}
                </p>
              </div>
            )}
          </div>
        </Card>

        {canDeleteWorkspace && (
          <TenantRequire2FACard />
        )}

        {canDeleteWorkspace && Boolean(workspace?.tenant) && (
          <Card className="gap-4 border-destructive/50 p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-destructive/10">
                <AlertTriangle className="h-5 w-5 text-destructive" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  {t('settings.danger.title', { defaultValue: 'Danger zone' })}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t('settings.danger.description', {
                    defaultValue: 'Deleting moves the workspace to trash. You have 30 days to restore it before all its content is permanently removed.',
                  })}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="destructive" onClick={() => { setDeleteConfirmName(''); setDeleteOpen(true) }}>
                <Trash2 className="mr-1 h-4 w-4" />
                {t('settings.danger.deleteAction', { defaultValue: 'Delete workspace' })}
              </Button>
            </div>
          </Card>
        )}
          </TabsContent>

          {showPlatformTab && (
            <TabsContent value="platform" className="mt-6 flex flex-col gap-6">
              <WorkspacesArchive />
            </TabsContent>
          )}
        </Tabs>
      </div>

      {/* Edit modal lives in DashboardLayout (URL-driven via
          ?modal=edit-workspace&modal_id=<uuid>); the Edit button above
          opens it through editModal.openModal(). */}

      <AlertDialog
        open={pendingDefault !== null}
        onOpenChange={(o) => !o && setPendingDefault(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.languages.defaultConfirmTitle', { defaultValue: 'Change default language?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.languages.defaultConfirmDescription', {
                lang: ALL_LOCALES.find((l) => l.code === pendingDefault)?.label ?? pendingDefault ?? '',
                defaultValue: 'Content lists will show "{{lang}}" by default. Existing content is not affected.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDefaultLocale} disabled={savingLocales}>
              {t('common.confirm', { defaultValue: 'Confirm' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingDeactivate !== null}
        onOpenChange={(o) => !o && setPendingDeactivate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.general.deactivateTitle', { defaultValue: 'Deactivate this workspace?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.general.deactivateDescription', {
                next: pendingDeactivate?.name ?? '',
                defaultValue: 'The workspace will be hidden from the switcher and its public URLs (/p/...) will return 404. Content is preserved and you can reactivate it later. After deactivating, you will be moved to "{{next}}".',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={() => persistActive(false, pendingDeactivate)} disabled={togglingActive}>
              {t('settings.general.deactivateAction', { defaultValue: 'Deactivate' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteOpen} onOpenChange={(o) => !o && setDeleteOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.danger.confirmTitle', { defaultValue: 'Delete this workspace?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.danger.confirmDescription', {
                name: workspace.name,
                defaultValue: 'This will move "{{name}}" to trash. You can restore it within 30 days; after that, all its content (pages, services, products, posts, members) will be permanently deleted.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground" htmlFor="ws-confirm">
              {t('settings.danger.confirmTypePrompt', {
                name: workspace.name,
                defaultValue: 'Type "{{name}}" to confirm',
              })}
            </label>
            <Input
              id="ws-confirm"
              value={deleteConfirmName}
              onChange={(e) => setDeleteConfirmName(e.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={!deleteCanProceed || deleting}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleting
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('settings.danger.deleteAction', { defaultValue: 'Delete workspace' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}



function TenantRequire2FACard() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [saving, setSaving] = useState(false)
  const { requestStepUp, stepUpDialog } = useStepUp()

  if (!user || user.tenant_id === null) return null
  // The policy belongs to the tenant's owners: staff looking at a tenant
  // they don't belong to don't get the card (the endpoint acts on their
  // membership-based tenant, not the one on screen).
  if (!(user.tenants ?? []).some((tenant) => tenant.id === user.tenant_id)) return null

  const handleToggle = async (next: boolean) => {
    setSaving(true)
    try {
      // Turning the requirement off re-authenticates (see useStepUp).
      if (next) await updateTenantRequire2fa(next)
      else await requestStepUp((current_password) => updateTenantRequire2fa(next, current_password ?? ''))
      setUser({ ...user, tenant_require_2fa: next })
      toast.success(t("settings.tenant.require2fa.savedToast", {
        defaultValue: next ? "Enforcement enabled" : "Enforcement disabled",
      }))
    } catch (err: unknown) {
      if (isStepUpCancelled(err)) return
      toast.error(localizedErrorOr(err, t("common.saveError", { defaultValue: "Could not save" })))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="cmp-tenant-require-2fa-card gap-4 p-6">
      {stepUpDialog}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">
              {t("settings.tenant.require2fa.title", { defaultValue: "Require two-factor authentication" })}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("settings.tenant.require2fa.description", {
                defaultValue: "When on, every user in this tenant is forced to set up 2FA at next login.",
              })}
            </p>
            {user.is_hijacked && (
              <p id="require-2fa-hijacked-hint" className="text-xs text-muted-foreground">
                {t("settings.tenant.require2fa.hijackedHint", {
                  defaultValue: "Not available while impersonating a user.",
                })}
              </p>
            )}
          </div>
        </div>
        <Switch
          checked={user.tenant_require_2fa}
          onCheckedChange={handleToggle}
          disabled={saving || Boolean(user.is_hijacked)}
          aria-label={t("settings.tenant.require2fa.title", { defaultValue: "Require two-factor authentication" })}
          aria-describedby={user.is_hijacked ? "require-2fa-hijacked-hint" : undefined}
        />
      </div>
    </Card>
  )
}
