import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { Globe, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useActiveWorkspace } from '@/stores/workspace'

const LOCALE_LABELS: Record<string, string> = {
  es: 'ES',
  en: 'EN',
  pt: 'PT',
  fr: 'FR',
  de: 'DE',
  it: 'IT',
}

interface Translation {
  id: number
  locale: string
  slug: string
}

interface LocaleSwitcherProps {
  currentLocale: string
  translationGroup: string
  fetchTranslations: () => Promise<Translation[]>
  onTranslate: (locale: string) => Promise<{ id: number }>
  buildEditUrl: (id: number) => string
}

export function LocaleSwitcher({
  currentLocale,
  translationGroup,
  fetchTranslations,
  onTranslate,
  buildEditUrl,
}: LocaleSwitcherProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const workspace = useActiveWorkspace()
  const supportedLocales = workspace?.supported_locales ?? []

  const [translations, setTranslations] = useState<Translation[]>([])
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!translationGroup) return
    fetchTranslations().then(setTranslations).catch(() => {})
  }, [translationGroup, fetchTranslations])

  if (supportedLocales.length < 2) return null

  const existingLocales = new Set(translations.map((t) => t.locale))
  const missingLocales = supportedLocales.filter((l) => !existingLocales.has(l))

  const handleCreate = async (locale: string) => {
    setCreating(true)
    try {
      const created = await onTranslate(locale)
      toast.success(t('locale.translationCreated', { defaultValue: `Translation (${locale.toUpperCase()}) created` }))
      navigate(buildEditUrl(created.id))
    } catch (err: unknown) {
      const apiError = err as { locale?: string[] }
      toast.error(apiError.locale?.[0] ?? t('locale.translationError', { defaultValue: 'Could not create translation' }))
    } finally {
      setCreating(false)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Globe className="h-3.5 w-3.5" />
          {LOCALE_LABELS[currentLocale] ?? currentLocale.toUpperCase()}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {translations.map((tr) => (
          <DropdownMenuItem
            key={tr.locale}
            onClick={() => tr.locale !== currentLocale && navigate(buildEditUrl(tr.id))}
            className={tr.locale === currentLocale ? 'bg-background font-medium' : ''}
          >
            <Badge
              variant={tr.locale === currentLocale ? 'default' : 'secondary'}
              className="mr-2 w-8 justify-center"
            >
              {LOCALE_LABELS[tr.locale] ?? tr.locale.toUpperCase()}
            </Badge>
            {tr.locale === currentLocale
              ? t('locale.current', { defaultValue: 'Current' })
              : t('locale.switchTo', { defaultValue: 'Switch' })}
          </DropdownMenuItem>
        ))}
        {missingLocales.length > 0 && (
          <>
            <DropdownMenuSeparator />
            {missingLocales.map((loc) => (
              <DropdownMenuItem
                key={loc}
                onClick={() => handleCreate(loc)}
                disabled={creating}
              >
                <Plus className="mr-2 h-3.5 w-3.5 text-indigo-500" />
                {t('locale.createTranslation', {
                  defaultValue: `Create {{locale}}`,
                  locale: LOCALE_LABELS[loc] ?? loc.toUpperCase(),
                })}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
