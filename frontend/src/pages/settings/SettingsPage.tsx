import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { AlertTriangle, Building2, Check, Globe, Pencil, Plus, Settings, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { WorkspacesArchive } from '@/components/workspace/WorkspacesArchive'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { canManageWorkspace, isTenantOwner } from '@/lib/permissions'
import { deleteWorkspace, updateWorkspace } from '@/lib/workspaces'
import { fetchMe } from '@/lib/auth'
import { useAuthStore } from '@/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/stores/workspace'

const ALL_LOCALES = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
]

const SLUG_REGEX = /^[a-z0-9-]+$/

export function SettingsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const workspace = useActiveWorkspace()
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const setActiveId = useWorkspaceStore((s) => s.setActiveId)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const canDeleteWorkspace = isTenantOwner(user)
  const manageAllowed = canManageWorkspace(user)
  // The archive endpoints (/api/workspaces/trash/, /inactive/) require
  // request.tenant. Staff users (is_tenant_owner=true via the SPA bypass)
  // without a tenant land on this tab but the API would 403 — show them a
  // hijack hint instead of mounting the broken archive.
  const showArchive = canDeleteWorkspace && Boolean(user?.tenant_id)
  const platformStaffWithoutTenant = Boolean(user?.is_staff) && !user?.tenant_id

  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') === 'platform' ? 'platform' : 'workspace'
  const setTab = useCallback((value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (value === 'workspace') next.delete('tab')
      else next.set('tab', value)
      return next
    })
  }, [setSearchParams])

  const [supported, setSupported] = useState<string[]>([])
  const [defaultLocale, setDefaultLocale] = useState('es')
  const [initialized, setInitialized] = useState(false)
  const [savingLocales, setSavingLocales] = useState(false)
  const [togglingActive, setTogglingActive] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [pendingDeactivate, setPendingDeactivate] = useState<{ id: string; name: string } | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmName, setDeleteConfirmName] = useState('')
  const [deleting, setDeleting] = useState(false)

  if (workspace && !initialized) {
    const raw = (workspace.supported_locales ?? []).filter(Boolean) as string[]
    if (workspace.default_locale && !raw.includes(workspace.default_locale)) {
      raw.unshift(workspace.default_locale)
    }
    setSupported(raw)
    setDefaultLocale(workspace.default_locale ?? 'es')
    setInitialized(true)
  }

  if (!workspace) return null

  const otherActive = workspaces.find((w) => w.id !== workspace.id && w.active)

  const availableToAdd = ALL_LOCALES.filter((l) => !supported.includes(l.code))

  const handleAddLocale = (code: string) => {
    if (!supported.includes(code)) {
      const next = [...supported, code]
      setSupported(next)
      if (next.length === 1) setDefaultLocale(code)
    }
  }

  const handleRemoveLocale = (code: string) => {
    const next = supported.filter((l) => l !== code)
    setSupported(next)
    if (defaultLocale === code && next.length > 0) {
      setDefaultLocale(next[0])
    }
  }

  const saveLocales = async () => {
    setSavingLocales(true)
    try {
      await updateWorkspace(workspace.id, {
        supported_locales: supported,
        default_locale: defaultLocale,
      })
      await fetchWorkspaces()
      toast.success(t('settings.toasts.saved', { defaultValue: 'Settings saved' }))
    } catch {
      toast.error(t('settings.toasts.error', { defaultValue: 'Could not save settings' }))
    } finally {
      setSavingLocales(false)
    }
  }

  const handleToggleActive = async (next: boolean) => {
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
      await updateWorkspace(workspace.id, { active: nextActive })
      const fresh = await fetchMe()
      setUser(fresh)
      await fetchWorkspaces()
      if (fresh.active_workspace_id) setActiveId(fresh.active_workspace_id)
      toast.success(
        nextActive
          ? t('settings.general.activatedToast', { defaultValue: 'Workspace activated' })
          : t('settings.general.deactivatedToast', {
              next: nextLanding?.name ?? '',
              defaultValue: 'Workspace deactivated. Switched to {{next}}.',
            }),
      )
      if (!nextActive) {
        setPendingDeactivate(null)
        navigate('/')
      }
    } catch {
      toast.error(t('settings.toasts.error', { defaultValue: 'Could not save settings' }))
    } finally {
      setTogglingActive(false)
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await deleteWorkspace(workspace.id)
      const fallback = workspaces.find((w) => w.id !== workspace.id && w.active)
      await fetchWorkspaces()
      if (fallback) setActiveId(fallback.id)
      toast.success(t('settings.danger.deletedToast', {
        name: workspace.name,
        defaultValue: 'Workspace {{name}} moved to trash',
      }))
      setDeleteOpen(false)
      navigate('/')
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('settings.danger.deleteError', {
        defaultValue: 'Could not delete the workspace',
      }))
    } finally {
      setDeleting(false)
    }
  }

  const localesChanged =
    JSON.stringify(supported) !== JSON.stringify(workspace.supported_locales) ||
    defaultLocale !== workspace.default_locale
  const deleteCanProceed = deleteConfirmName === workspace.name

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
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

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList variant="line" className="border-b border-border">
            <TabsTrigger value="workspace">
              <Settings className="h-4 w-4" />
              {t('settings.tabs.workspace', {
                name: workspace.name,
                defaultValue: 'Workspace · {{name}}',
              })}
            </TabsTrigger>
            <TabsTrigger value="platform">
              <Building2 className="h-4 w-4" />
              {t('settings.tabs.platform', { defaultValue: 'Platform' })}
            </TabsTrigger>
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
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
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
                {supported.filter(Boolean).map((code) => {
                  const locale = ALL_LOCALES.find((l) => l.code === code)
                  return (
                    <Badge key={code} variant="secondary" className="gap-1.5 py-1.5 pl-3 pr-1.5">
                      {locale?.label ?? code.toUpperCase()}
                      {code === defaultLocale && (
                        <Check className="h-3 w-3 text-emerald-500" />
                      )}
                      {manageAllowed && (
                        <button
                          type="button"
                          className="ml-1 rounded-full p-0.5 hover:bg-slate-200"
                          onClick={() => handleRemoveLocale(code)}
                          aria-label={`Remove ${code}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </Badge>
                  )
                })}
                {manageAllowed && availableToAdd.length > 0 && (
                  <Select onValueChange={handleAddLocale}>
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

            {supported.length >= 2 && (
              <div>
                <p className="mb-2 text-sm font-medium text-foreground">
                  {t('settings.languages.default', { defaultValue: 'Default language' })}
                </p>
                <Select value={defaultLocale} onValueChange={setDefaultLocale} disabled={!manageAllowed}>
                  <SelectTrigger className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {supported.filter(Boolean).map((code) => {
                      const locale = ALL_LOCALES.find((l) => l.code === code)
                      return (
                        <SelectItem key={code} value={code}>
                          {locale?.label ?? code.toUpperCase()}
                        </SelectItem>
                      )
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

        {manageAllowed && localesChanged && (
          <div className="flex justify-end">
            <Button onClick={saveLocales} disabled={savingLocales}>
              {savingLocales
                ? t('settings.saving', { defaultValue: 'Saving...' })
                : t('settings.save', { defaultValue: 'Save changes' })}
            </Button>
          </div>
        )}

        {canDeleteWorkspace && Boolean(user?.tenant_id) && (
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

          <TabsContent value="platform" className="mt-6 flex flex-col gap-6">
            {showArchive ? (
              <WorkspacesArchive />
            ) : platformStaffWithoutTenant ? (
              <p className="text-sm text-muted-foreground">
                {t('settings.tabs.platformStaffNoTenant', {
                  defaultValue: 'Archived workspaces are scoped to a tenant. Use Hijack from /admin to act as a tenant member and manage that tenant’s archive.',
                })}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('settings.tabs.platformForbidden', {
                  defaultValue: 'Tenant-level settings will live here. Available to tenant owners only.',
                })}
              </p>
            )}
          </TabsContent>
        </Tabs>
      </div>

      <EditWorkspaceDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        workspace={workspace}
        onSaved={async () => {
          await fetchWorkspaces()
          setEditOpen(false)
        }}
      />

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
              autoFocus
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

interface EditWorkspaceDialogProps {
  open: boolean
  onClose: () => void
  workspace: { id: string; name: string; slug: string }
  onSaved: () => Promise<void> | void
}

function EditWorkspaceDialog({ open, onClose, workspace, onSaved }: EditWorkspaceDialogProps) {
  const { t } = useTranslation()
  const [name, setName] = useState(workspace.name)
  const [slug, setSlug] = useState(workspace.slug)
  const [saving, setSaving] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  // Reset form when dialog opens for a different workspace.
  if (open && (name === '' && workspace.name !== '') && !saving) {
    setName(workspace.name)
    setSlug(workspace.slug)
  }

  const slugChanged = slug !== workspace.slug
  const nameChanged = name.trim() !== workspace.name
  const slugValid = SLUG_REGEX.test(slug)
  const nameValid = name.trim().length > 0 && name.trim().length <= 255

  const close = () => {
    setName(workspace.name)
    setSlug(workspace.slug)
    setServerError(null)
    onClose()
  }

  const persist = async () => {
    setSaving(true)
    setServerError(null)
    try {
      await updateWorkspace(workspace.id, {
        name: name.trim(),
        slug,
      })
      toast.success(t('settings.toasts.saved', { defaultValue: 'Settings saved' }))
      await onSaved()
      setConfirmOpen(false)
    } catch (err: unknown) {
      const apiError = err as { detail?: string; slug?: string; name?: string }
      const msg = apiError.slug ?? apiError.name ?? apiError.detail
      if (msg) setServerError(msg)
      toast.error(msg ?? t('settings.toasts.error', { defaultValue: 'Could not save settings' }))
    } finally {
      setSaving(false)
    }
  }

  const onSubmit = () => {
    if (slugChanged) {
      setConfirmOpen(true)
    } else {
      void persist()
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !v && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t('settings.general.editTitle', { defaultValue: 'Edit workspace' })}
            </DialogTitle>
            <DialogDescription>
              {t('settings.general.editHint', {
                defaultValue: 'Name is shown across the app. Slug is part of public URLs (/p/<tenant>/<slug>/...).',
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="ws-edit-name">
                {t('settings.general.name', { defaultValue: 'Name' })}
              </label>
              <Input
                id="ws-edit-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={255}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="ws-edit-slug">
                {t('settings.general.slug', { defaultValue: 'Slug' })}
              </label>
              <Input
                id="ws-edit-slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                maxLength={255}
                aria-invalid={!slugValid}
              />
              <p className="text-xs text-muted-foreground">
                {t('settings.general.slugHint', {
                  defaultValue: 'Lowercase letters, numbers, hyphens. Used in public URLs — changing it breaks shared links.',
                })}
              </p>
              {!slugValid && slug.length > 0 && (
                <p className="text-xs text-destructive">
                  {t('settings.general.slugInvalid', {
                    defaultValue: 'Only lowercase letters, numbers and hyphens are allowed.',
                  })}
                </p>
              )}
            </div>
            {serverError && (
              <p className="text-sm text-destructive">{serverError}</p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={saving}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button
              type="button"
              onClick={onSubmit}
              disabled={saving || !slugValid || !nameValid || (!nameChanged && !slugChanged)}
            >
              {saving
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('settings.save', { defaultValue: 'Save changes' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !o && setConfirmOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.general.slugConfirmTitle', { defaultValue: 'Confirm URL change' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.general.slugConfirmDescription', {
                defaultValue: 'Changing the slug rewrites the workspace\'s public URLs. Shared links, bookmarks, sitemaps, and integrations using the old URL will stop working.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="font-mono text-xs">
            <span className="text-muted-foreground">/p/.../{workspace.slug}/...</span>
            {' → '}
            <span className="text-foreground">/p/.../{slug}/...</span>
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </AlertDialogCancel>
            <AlertDialogAction onClick={persist} disabled={saving}>
              {saving
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('settings.general.slugConfirmAction', { defaultValue: 'Change URL and save' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
