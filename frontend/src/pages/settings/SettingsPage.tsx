import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { AlertTriangle, Check, Globe, Plus, Settings, Trash, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { isTenantOwner } from '@/lib/permissions'
import { deleteWorkspace, updateWorkspace } from '@/lib/workspaces'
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

export function SettingsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const workspace = useActiveWorkspace()
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const setActiveId = useWorkspaceStore((s) => s.setActiveId)
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const user = useAuthStore((s) => s.user)
  const canDeleteWorkspace = isTenantOwner(user)

  const [name, setName] = useState('')
  const [active, setActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [supported, setSupported] = useState<string[]>([])
  const [defaultLocale, setDefaultLocale] = useState('es')
  const [initialized, setInitialized] = useState(false)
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
    setName(workspace.name)
    setActive(workspace.active)
    setInitialized(true)
  }

  if (!workspace) return null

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

  const handleSave = async () => {
    setSaving(true)
    try {
      await updateWorkspace(workspace.id, {
        name: name.trim(),
        active,
        supported_locales: supported,
        default_locale: defaultLocale,
      })
      await fetchWorkspaces()
      toast.success(t('settings.toasts.saved', { defaultValue: 'Settings saved' }))
    } catch {
      toast.error(t('settings.toasts.error', { defaultValue: 'Could not save settings' }))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!workspace) return
    setDeleting(true)
    try {
      await deleteWorkspace(workspace.id)
      // Pick another active workspace to land on
      const fallback = workspaces.find((w) => w.id !== workspace.id && w.active)
      await fetchWorkspaces()
      if (fallback) {
        setActiveId(fallback.id)
      }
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

  const hasChanges =
    name.trim() !== workspace.name ||
    active !== workspace.active ||
    JSON.stringify(supported) !== JSON.stringify(workspace.supported_locales) ||
    defaultLocale !== workspace.default_locale
  const nameValid = name.trim().length > 0 && name.trim().length <= 255
  const deleteCanProceed = deleteConfirmName === workspace.name

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            {t('settings.title', { defaultValue: 'Botlya configuration' })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('settings.subtitle', {
              defaultValue: 'Workspace settings, languages, and personal preferences. Tenant-wide and global settings will live here too as they are added.',
            })}
          </p>
        </div>

        <Card className="gap-6 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
              <Settings className="h-5 w-5 text-muted-foreground" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">
                {t('settings.general.title', { defaultValue: 'General' })}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t('settings.general.description', { defaultValue: 'Workspace name and visibility.' })}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-foreground" htmlFor="ws-name">
                {t('settings.general.name', { defaultValue: 'Name' })}
              </label>
              <Input
                id="ws-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={255}
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">
                  {t('settings.general.activeLabel', { defaultValue: 'Active' })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('settings.general.activeHint', {
                    defaultValue: 'When off, the workspace is hidden from the workspace switcher. Content is preserved and the toggle is reversible.',
                  })}
                </p>
              </div>
              <Switch
                checked={active}
                onCheckedChange={setActive}
                aria-label={t('settings.general.activeLabel', { defaultValue: 'Active' })}
              />
            </div>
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
                      <button
                        type="button"
                        className="ml-1 rounded-full p-0.5 hover:bg-slate-200"
                        onClick={() => handleRemoveLocale(code)}
                        aria-label={`Remove ${code}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  )
                })}
                {availableToAdd.length > 0 && (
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
                <Select value={defaultLocale} onValueChange={setDefaultLocale}>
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

        {hasChanges && (
          <div className="flex justify-end">
            <Button onClick={handleSave} disabled={saving || !nameValid}>
              {saving
                ? t('settings.saving', { defaultValue: 'Saving...' })
                : t('settings.save', { defaultValue: 'Save changes' })}
            </Button>
          </div>
        )}

        {canDeleteWorkspace && (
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
              <Button variant="outline" onClick={() => navigate('/settings/workspaces/trash')}>
                <Trash className="mr-1 h-4 w-4" />
                {t('settings.danger.viewTrash', { defaultValue: 'View workspaces trash' })}
              </Button>
              <Button variant="destructive" onClick={() => { setDeleteConfirmName(''); setDeleteOpen(true) }}>
                <Trash2 className="mr-1 h-4 w-4" />
                {t('settings.danger.deleteAction', { defaultValue: 'Delete workspace' })}
              </Button>
            </div>
          </Card>
        )}
      </div>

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
