import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FileText, Globe, EyeOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { updatePage } from '@/lib/pages'
import { canEdit } from '@/lib/permissions'
import { useAuthStore } from '@/stores/auth'
import { usePagesContext } from './pages-context'

const LOCALE_LABELS: Record<string, string> = {
  es: 'ES', en: 'EN', pt: 'PT', fr: 'FR', de: 'DE', it: 'IT',
}

export function PagesEmptyState() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const { pages, upsertPage, locale } = usePagesContext()
  const [confirmDeactivateAll, setConfirmDeactivateAll] = useState(false)
  const [saving, setSaving] = useState(false)

  const totalPages = pages.length
  const activePages = pages.filter((p) => p.status === 'active').length
  const draftPages = totalPages - activePages
  const localeLabel = LOCALE_LABELS[locale] ?? locale.toUpperCase()

  const handleDeactivateAll = async () => {
    setSaving(true)
    try {
      const activeList = pages.filter((p) => p.status === 'active')
      const results = await Promise.all(
        activeList.map((p) => updatePage(p.id, { status: 'draft' })),
      )
      for (const updated of results) {
        upsertPage(updated)
      }
      setConfirmDeactivateAll(false)
      toast.success(t('pages.overview.deactivatedAll', { count: activeList.length }))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('pages.errors.save'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="flex flex-col items-center gap-1 rounded-2xl bg-card p-4 border border-border">
          <span className="text-2xl font-bold text-foreground">{totalPages}</span>
          <span className="text-xs text-muted-foreground">{t('pages.overview.total')}</span>
        </div>
        <div className="flex flex-col items-center gap-1 rounded-2xl bg-card p-4 border border-border">
          <span className="text-2xl font-bold text-indigo-500">{activePages}</span>
          <span className="text-xs text-muted-foreground">{t('pages.overview.active')}</span>
        </div>
        <div className="flex flex-col items-center gap-1 rounded-2xl bg-card p-4 border border-border">
          <span className="text-2xl font-bold text-muted-foreground">{draftPages}</span>
          <span className="text-xs text-muted-foreground">{t('pages.overview.drafts')}</span>
        </div>
      </div>

      {/* General options */}
      <div className="flex flex-col gap-4 rounded-2xl bg-card p-6 border border-border">
        <h2 className="text-base font-semibold text-foreground">
          {t('pages.overview.settingsTitle')}
        </h2>

        {/* Default language */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-500">
              <Globe className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">
                {t('pages.overview.defaultLanguage')}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('pages.overview.defaultLanguageHint')}
              </p>
            </div>
          </div>
          <Select defaultValue="es">
            <SelectTrigger className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="es">Español</SelectItem>
              <SelectItem value="en">English</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Deactivate all (scoped to the current locale tab) */}
        {editAllowed && activePages > 0 && (
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-50 text-rose-500">
                <EyeOff className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">
                  {t('pages.overview.deactivateAllLocale', {
                    locale: localeLabel,
                    defaultValue: 'Deactivate all ({{locale}})',
                  })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('pages.overview.deactivateAllHint')}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmDeactivateAll(true)}
              className="text-rose-500 hover:text-rose-600"
            >
              <EyeOff className="h-4 w-4" />
              {t('pages.overview.deactivateAllLocaleBtn', {
                locale: localeLabel,
                defaultValue: 'Deactivate all ({{locale}})',
              })}
            </Button>
          </div>
        )}
      </div>

      {/* Empty hint when no pages */}
      {totalPages === 0 && (
        <div className="flex flex-1 items-center justify-center rounded-2xl bg-card p-6 border border-border">
          <div className="flex flex-col items-center gap-3 text-center">
            <FileText className="h-12 w-12 text-slate-300" />
            <p className="text-sm text-muted-foreground">{t('pages.editor.selectPrompt')}</p>
          </div>
        </div>
      )}

      {/* Confirm deactivate all (locale-scoped) */}
      <Dialog open={confirmDeactivateAll} onOpenChange={setConfirmDeactivateAll}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('pages.overview.confirmDeactivateLocaleTitle', {
                locale: localeLabel,
                defaultValue: 'Deactivate all {{locale}} pages',
              })}
            </DialogTitle>
            <DialogDescription>
              {t('pages.overview.confirmDeactivateLocaleDescription', {
                count: activePages,
                locale: localeLabel,
                defaultValue: 'This will hide all {{count}} active {{locale}} page(s) from the public site. Pages in other languages are not affected.',
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDeactivateAll(false)} disabled={saving}>
              {t('pages.editor.cancel')}
            </Button>
            <Button variant="destructive" onClick={handleDeactivateAll} disabled={saving}>
              {saving ? t('pages.editor.saving') : t('pages.overview.deactivateAllLocaleBtn', { locale: localeLabel, defaultValue: 'Deactivate all ({{locale}})' })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
