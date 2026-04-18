import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '@/i18n'
import { Globe, Moon, Sun, Monitor } from 'lucide-react'
import { Card } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import { useAuthStore } from '@/stores/auth'
import { updateUiLocale } from '@/lib/auth'

const ALL_LOCALES = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
  { code: 'pt', label: 'Português' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
]

export function ProfilePage() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)

  const [uiLocale, setUiLocale] = useState(user?.ui_locale || i18n.language)
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'system')

  const displayName =
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.username || ''

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <h1 className="text-2xl font-semibold text-foreground">
          {t('profile.title', { defaultValue: 'Profile' })}
        </h1>

        {/* User info */}
        <Card className="gap-4 p-6">
          <h2 className="text-base font-semibold text-foreground">
            {t('profile.account', { defaultValue: 'Account' })}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-xs text-muted-foreground">{t('profile.name', { defaultValue: 'Name' })}</p>
              <p className="text-sm font-medium text-foreground">{displayName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('profile.email', { defaultValue: 'Email' })}</p>
              <p className="text-sm font-medium text-foreground">{user?.email}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('profile.role', { defaultValue: 'Role' })}</p>
              <p className="text-sm font-medium text-foreground capitalize">{user?.role}</p>
            </div>
          </div>
        </Card>

        {/* Preferences */}
        <Card className="gap-4 p-6">
          <h2 className="text-base font-semibold text-foreground">
            {t('profile.preferences', { defaultValue: 'Preferences' })}
          </h2>

          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50">
                  <Globe className="h-4 w-4 text-indigo-500" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {t('profile.uiLanguage', { defaultValue: 'Interface language' })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('profile.uiLanguageHint', { defaultValue: 'Language for menus and buttons.' })}
                  </p>
                </div>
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
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50">
                  {theme === 'dark' ? (
                    <Moon className="h-4 w-4 text-amber-500" />
                  ) : theme === 'light' ? (
                    <Sun className="h-4 w-4 text-amber-500" />
                  ) : (
                    <Monitor className="h-4 w-4 text-amber-500" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {t('profile.theme', { defaultValue: 'Theme' })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('profile.themeHint', { defaultValue: 'Choose light, dark, or follow system.' })}
                  </p>
                </div>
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
                    {t('profile.themeSystem', { defaultValue: 'System' })}
                  </SelectItem>
                  <SelectItem value="light">
                    {t('profile.themeLight', { defaultValue: 'Light' })}
                  </SelectItem>
                  <SelectItem value="dark">
                    {t('profile.themeDark', { defaultValue: 'Dark' })}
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
