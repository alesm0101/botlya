import { useTranslation } from 'react-i18next'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useActiveWorkspace } from '@/stores/workspace'

const LOCALE_LABELS: Record<string, string> = {
  es: 'Español',
  en: 'English',
  pt: 'Português',
  fr: 'Français',
  de: 'Deutsch',
  it: 'Italiano',
}

interface LocaleFilterProps {
  value: string
  onChange: (locale: string) => void
}

export function LocaleFilter({ value, onChange }: LocaleFilterProps) {
  const { t } = useTranslation()
  const workspace = useActiveWorkspace()
  const locales = (workspace?.supported_locales ?? []).filter(Boolean) as string[]

  if (locales.length < 2) return null

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-32">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {locales.map((loc) => (
          <SelectItem key={loc} value={loc}>
            {LOCALE_LABELS[loc] ?? loc.toUpperCase()}
          </SelectItem>
        ))}
        <SelectItem value="all">
          {t('locale.all', { defaultValue: 'All languages' })}
        </SelectItem>
      </SelectContent>
    </Select>
  )
}
