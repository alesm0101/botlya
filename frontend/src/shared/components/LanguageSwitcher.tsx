import { useTranslation } from 'react-i18next'
import { Languages } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select'
import { UI_LANGUAGES, setUiLanguage } from '@/shared/i18n'
import { cn } from '@/shared/lib/utils'

/**
 * ES/EN switcher for the logged-out pages (login, password reset, invite,
 * 2FA activation), where the profile selector isn't reachable. Only changes
 * this browser's language; on login, an account without a saved language
 * adopts it (stores/auth.ts `rememberDetectedLocale`).
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { t, i18n } = useTranslation()
  const current = UI_LANGUAGES.some((l) => l.code === i18n.language) ? i18n.language : 'en'

  return (
    <Select
      items={UI_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
      value={current}
      onValueChange={(code) => { if (code) setUiLanguage(code) }}
    >
      <SelectTrigger
        size="sm"
        aria-label={t('auth.language', { defaultValue: 'Language' })}
        className={cn('cmp-language-switcher w-auto gap-1.5', className)}
      >
        <Languages className="h-4 w-4 text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {UI_LANGUAGES.map((l) => (
          <SelectItem key={l.code} value={l.code}>
            {l.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
