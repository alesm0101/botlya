import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '@/i18n'
import { Check, Globe, Plus, User, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { useActiveWorkspace, useWorkspaceStore } from '@/stores/workspace'
import { useAuthStore } from '@/stores/auth'
import { updateUiLocale } from '@/lib/auth'
import { updateWorkspace } from '@/lib/workspaces'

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
  const workspace = useActiveWorkspace()
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const user = useAuthStore((s) => s.user)

  const [saving, setSaving] = useState(false)
  const [uiLocale, setUiLocale] = useState(user?.ui_locale || i18n.language)
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'system')
  const [supported, setSupported] = useState<string[]>(workspace?.supported_locales ?? [])
  const [defaultLocale, setDefaultLocale] = useState(workspace?.default_locale ?? 'es')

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

  const hasChanges =
    JSON.stringify(supported) !== JSON.stringify(workspace.supported_locales) ||
    defaultLocale !== workspace.default_locale

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <h1 className="text-2xl font-semibold text-slate-900">
          {t('settings.title', { defaultValue: 'Settings' })}
        </h1>

        <Card className="gap-6 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50">
              <Globe className="h-5 w-5 text-indigo-500" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {t('settings.languages.title', { defaultValue: 'Languages' })}
              </h2>
              <p className="text-sm text-slate-500">
                {t('settings.languages.description', { defaultValue: 'Configure which languages are available for content in this workspace.' })}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-slate-700">
                {t('settings.languages.supported', { defaultValue: 'Supported languages' })}
              </p>
              <div className="flex items-center gap-2">
                {supported.map((code) => {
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
                <p className="mb-2 text-sm font-medium text-slate-700">
                  {t('settings.languages.default', { defaultValue: 'Default language' })}
                </p>
                <Select value={defaultLocale} onValueChange={setDefaultLocale}>
                  <SelectTrigger className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {supported.map((code) => {
                      const locale = ALL_LOCALES.find((l) => l.code === code)
                      return (
                        <SelectItem key={code} value={code}>
                          {locale?.label ?? code.toUpperCase()}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-xs text-slate-500">
                  {t('settings.languages.defaultHint', { defaultValue: 'Content lists will show this language by default.' })}
                </p>
              </div>
            )}
          </div>

          {hasChanges && (
            <div className="flex justify-end border-t border-slate-100 pt-4">
              <Button onClick={handleSave} disabled={saving}>
                {saving
                  ? t('settings.saving', { defaultValue: 'Saving...' })
                  : t('settings.save', { defaultValue: 'Save changes' })}
              </Button>
            </div>
          )}
        </Card>

        {/* User preferences */}
        <Card className="gap-6 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50">
              <User className="h-5 w-5 text-emerald-500" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {t('settings.preferences.title', { defaultValue: 'Preferences' })}
              </h2>
              <p className="text-sm text-slate-500">
                {t('settings.preferences.description', { defaultValue: 'Personal display settings for your account.' })}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-700">
                  {t('settings.preferences.uiLanguage', { defaultValue: 'Interface language' })}
                </p>
                <p className="text-xs text-slate-500">
                  {t('settings.preferences.uiLanguageHint', { defaultValue: 'Language for menus and buttons.' })}
                </p>
              </div>
              <Select
                value={uiLocale}
                onValueChange={async (val) => {
                  setUiLocale(val)
                  i18n.changeLanguage(val)
                  localStorage.setItem('ui_locale', val)
                  try {
                    await updateUiLocale(val)
                  } catch { /* best-effort */ }
                }}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALL_LOCALES.map((l) => (
                    <SelectItem key={l.code} value={l.code}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-700">
                  {t('settings.preferences.theme', { defaultValue: 'Theme' })}
                </p>
                <p className="text-xs text-slate-500">
                  {t('settings.preferences.themeHint', { defaultValue: 'Choose light, dark, or follow system.' })}
                </p>
              </div>
              <Select
                value={theme}
                onValueChange={(val) => {
                  setTheme(val)
                  localStorage.setItem('theme', val)
                  const root = document.documentElement
                  if (val === 'dark') {
                    root.classList.add('dark')
                  } else if (val === 'light') {
                    root.classList.remove('dark')
                  } else {
                    if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
                      root.classList.add('dark')
                    } else {
                      root.classList.remove('dark')
                    }
                  }
                }}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="system">
                    {t('settings.preferences.themeSystem', { defaultValue: 'System' })}
                  </SelectItem>
                  <SelectItem value="light">
                    {t('settings.preferences.themeLight', { defaultValue: 'Light' })}
                  </SelectItem>
                  <SelectItem value="dark">
                    {t('settings.preferences.themeDark', { defaultValue: 'Dark' })}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
