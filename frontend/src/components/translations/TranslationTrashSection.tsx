import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArchiveRestore, History, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  getSlugConflicts, isLocaleConflict, isSlugConflict, type SlugConflict,
} from '@/lib/lifecycle'

export interface TrashedTranslation {
  /** Translation row id — list key (the same locale can appear twice after
   *  delete → recreate → delete). */
  id: string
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
 *  Renders nothing while empty or for roles without restore authority.
 *  Restore handles the 409 conflict contract: slug_conflict → confirm dialog
 *  with "Restore anyway" (override re-slugs the restored row);
 *  locale_conflict → explanatory error toast. */
export function TranslationTrashSection({
  refreshKey, canRestore, load, restore, onRestored,
}: Props) {
  const { t } = useTranslation()
  const [items, setItems] = useState<TrashedTranslation[]>([])
  const [internalKey, setInternalKey] = useState(0)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [conflict, setConflict] = useState<{ locale: string; conflicts: SlugConflict[] } | null>(null)
  // Latest-load ref: the fetch effect reads through it so `load` (an inline
  // closure in callers) never needs to be a dependency.
  const loadRef = useRef(load)
  loadRef.current = load
  // Monotonic token: a stale response (e.g. fetch raced by a restore that
  // already filtered the list) must not overwrite newer state.
  const fetchToken = useRef(0)

  useEffect(() => {
    // Restore is the only action here — without it the section is dead
    // weight (and the GET may 403 for viewers anyway).
    if (!canRestore) return
    const token = ++fetchToken.current
    loadRef.current()
      .then((list) => {
        // Restore is locale-addressed and the backend restores the NEWEST
        // trashed version, so collapse duplicate locales (delete → recreate
        // → delete) to one row — the list arrives newest-first.
        const seen = new Set<string>()
        const deduped = list.filter((item) => {
          if (seen.has(item.locale)) return false
          seen.add(item.locale)
          return true
        })
        // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch result
        if (token === fetchToken.current) setItems(deduped)
      })
      .catch(() => {
        /* non-blocking section — fetch errors just keep it hidden */
      })
  }, [refreshKey, internalKey, canRestore])

  if (!canRestore || items.length === 0) return null

  const handleRestore = async (locale: string, override: boolean) => {
    setRestoring(locale)
    try {
      await restore(locale, override)
    } catch (err: unknown) {
      if (isSlugConflict(err)) {
        setConflict({ locale, conflicts: getSlugConflicts(err) })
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
      setRestoring(null)
      return
    }
    // Restore committed — invalidate any in-flight fetch and re-sync from
    // the server instead of trusting a local filter.
    fetchToken.current++
    setItems((prev) => prev.filter((i) => i.locale !== locale))
    setInternalKey((k) => k + 1)
    toast.success(
      t('translations.trash.restored', {
        locale: locale.toUpperCase(),
        defaultValue: '{{locale}} translation restored',
      }),
    )
    try {
      await onRestored(locale)
    } catch {
      // The restore itself succeeded — only the editor refetch failed.
      toast.error(t('translations.trash.refreshError', {
        defaultValue: 'Restored, but the editor could not refresh — reload the page.',
      }))
    } finally {
      setRestoring(null)
    }
  }

  return (
    <div className="cmp-translation-trash-section rounded-lg border border-dashed border-border bg-muted/30 p-4">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <History className="h-3.5 w-3.5" aria-hidden="true" />
        {t('translations.trash.title', { defaultValue: 'Deleted translations' })}
      </p>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <Badge variant="secondary">{item.locale.toUpperCase()}</Badge>
              <span className="truncate text-sm text-muted-foreground">{item.title}</span>
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={restoring !== null}
              onClick={() => void handleRestore(item.locale, false)}
            >
              {restoring === item.locale ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ArchiveRestore className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              )}
              {t('translations.trash.restore', { defaultValue: 'Restore' })}
            </Button>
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
                  'The URL {{slugs}} is now used by other content. Restoring anyway will rename the conflicting slug(s) of the restored content (e.g. "home" → "home-2"); the existing content keeps its URL.',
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
