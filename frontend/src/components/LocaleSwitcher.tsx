import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { ChevronDown, Globe, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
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
  buildEditUrl: (id: number) => string
  translate: (locale: string, skipTranslation: boolean) => Promise<{ id: number }>
}

interface ApiError {
  status?: number
  error?: string
  message?: string
  detail?: string
}

export function LocaleSwitcher({
  currentLocale,
  translationGroup,
  fetchTranslations,
  buildEditUrl,
  translate,
}: LocaleSwitcherProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const workspace = useActiveWorkspace()
  const supportedLocales = (workspace?.supported_locales ?? []).filter(Boolean) as string[]

  const [translations, setTranslations] = useState<Translation[]>([])
  const [creatingLocale, setCreatingLocale] = useState<string | null>(null)
  const [fallbackLocale, setFallbackLocale] = useState<string | null>(null)

  useEffect(() => {
    if (!translationGroup) return
    fetchTranslations().then(setTranslations).catch(() => {})
  }, [translationGroup, fetchTranslations])

  if (supportedLocales.length < 2) return null

  const existingLocales = new Set(translations.map((t) => t.locale))
  const missingLocales = supportedLocales.filter((l) => !existingLocales.has(l))

  const runTranslate = async (locale: string, skip: boolean) => {
    setCreatingLocale(locale)
    try {
      const created = await translate(locale, skip)
      navigate(buildEditUrl(created.id))
    } catch (err) {
      const apiError = err as ApiError
      if (apiError.status === 502 && apiError.error === 'translation_failed') {
        setFallbackLocale(locale)
      } else {
        toast.error(apiError.detail ?? t('locale.translateError'))
      }
    } finally {
      setCreatingLocale(null)
    }
  }

  const handleCreate = (locale: string) => {
    runTranslate(locale, false)
  }

  const handleFallbackClone = () => {
    if (!fallbackLocale) return
    const locale = fallbackLocale
    setFallbackLocale(null)
    runTranslate(locale, true)
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          <Globe className="h-3.5 w-3.5" />
          {LOCALE_LABELS[currentLocale] ?? currentLocale.toUpperCase()}
          <ChevronDown className="h-3 w-3 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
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
              {missingLocales.map((loc) => {
                const isCreating = creatingLocale === loc
                return (
                  <DropdownMenuItem
                    key={loc}
                    onClick={(e) => {
                      if (creatingLocale) {
                        e.preventDefault()
                        return
                      }
                      handleCreate(loc)
                    }}
                    disabled={!!creatingLocale}
                  >
                    {isCreating ? (
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin text-muted-foreground" />
                    ) : (
                      <Plus className="mr-2 h-3.5 w-3.5 text-indigo-500" />
                    )}
                    {isCreating
                      ? t('locale.creating', { defaultValue: 'Creating translation…' })
                      : t('locale.createTranslation', {
                          defaultValue: `Create {{locale}}`,
                          locale: LOCALE_LABELS[loc] ?? loc.toUpperCase(),
                        })}
                  </DropdownMenuItem>
                )
              })}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={!!fallbackLocale} onOpenChange={(open) => !open && setFallbackLocale(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('locale.translateFailedTitle', { defaultValue: 'Translation service unavailable' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('locale.translateFailedDescription', {
                defaultValue:
                  "We couldn't reach the translation service. Nothing was saved yet — you can clone the content as a copy and translate manually, or cancel.",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('locale.cancel', { defaultValue: 'Cancel' })}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleFallbackClone}>
              {t('locale.cloneWithoutTranslating', { defaultValue: 'Clone without translating' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
