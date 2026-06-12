import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArchiveRestore, History } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { isLocaleConflict, isSlugConflict, type SlugConflict } from '@/lib/lifecycle'

export interface TrashedTranslation {
  locale: string
  title: string
}

interface Props {
  /** Bump to re-fetch (e.g. after deleting a translation). */
  refreshKey: number
  canRestore: boolean
  load: () => Promise<TrashedTranslation[]>
  /** Must reject with the apiFetch 409 error on slug/locale conflicts. */
  restore: (locale: string, override: boolean) => Promise<void>
  onRestored: (locale: string) => void | Promise<void>
}

/** Per-editor trash for soft-deleted translations (pages & services).
 *  Renders nothing while empty. Restore handles the 409 conflict contract:
 *  slug_conflict → confirm dialog with "Restore anyway" (override re-slugs
 *  the restored row); locale_conflict → explanatory error toast. */
export function TranslationTrashSection({
  refreshKey, canRestore, load, restore, onRestored,
}: Props) {
  const { t } = useTranslation()
  const [items, setItems] = useState<TrashedTranslation[]>([])
  const [restoring, setRestoring] = useState<string | null>(null)
  const [conflict, setConflict] = useState<{ locale: string; conflicts: SlugConflict[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    load()
      .then((list) => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch result
        if (!cancelled) setItems(list)
      })
      .catch(() => {
        /* non-blocking section — fetch errors just keep it hidden */
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is an inline closure; refreshKey drives re-fetch
  }, [refreshKey])

  if (items.length === 0) return null

  const handleRestore = async (locale: string, override: boolean) => {
    setRestoring(locale)
    try {
      await restore(locale, override)
      setItems((prev) => prev.filter((i) => i.locale !== locale))
      toast.success(
        t('translations.trash.restored', {
          locale: locale.toUpperCase(),
          defaultValue: '{{locale}} translation restored',
        }),
      )
      await onRestored(locale)
    } catch (err: unknown) {
      if (isSlugConflict(err)) {
        setConflict({ locale, conflicts: err.conflicts ?? [] })
      } else if (isLocaleConflict(err)) {
        toast.error(
          t('translations.trash.localeConflict', {
            locale: locale.toUpperCase(),
            defaultValue:
              'A live {{locale}} translation already exists. Delete it first to restore this one.',
          }),
        )
      } else {
        toast.error(t('translations.trash.restoreError', { defaultValue: 'Could not restore translation' }))
      }
    } finally {
      setRestoring(null)
    }
  }

  return (
    <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <History className="h-3.5 w-3.5" aria-hidden="true" />
        {t('translations.trash.title', { defaultValue: 'Deleted translations' })}
      </p>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.locale} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <Badge variant="secondary">{item.locale.toUpperCase()}</Badge>
              <span className="truncate text-sm text-muted-foreground">{item.title}</span>
            </span>
            {canRestore && (
              <Button
                size="sm"
                variant="outline"
                disabled={restoring !== null}
                onClick={() => void handleRestore(item.locale, false)}
              >
                <ArchiveRestore className="mr-1 h-3.5 w-3.5" />
                {t('translations.trash.restore', { defaultValue: 'Restore' })}
              </Button>
            )}
          </li>
        ))}
      </ul>

      <AlertDialog open={conflict !== null} onOpenChange={(o) => !o && setConflict(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('translations.trash.conflictTitle', { defaultValue: 'Slug already in use' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('translations.trash.conflictDescription', {
                slugs: (conflict?.conflicts ?? []).map((c) => `/${c.slug}`).join(', '),
                defaultValue:
                  'The URL {{slugs}} is now used by other content. Restoring anyway will rename the restored translation (e.g. "home" → "home-2"); the existing content keeps its URL.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const locale = conflict?.locale
                setConflict(null)
                if (locale) void handleRestore(locale, true)
              }}
            >
              {t('translations.trash.restoreAnyway', { defaultValue: 'Restore anyway' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
