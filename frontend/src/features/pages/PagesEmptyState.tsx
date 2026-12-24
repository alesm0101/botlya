import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Globe } from 'lucide-react'
import { toast } from 'sonner'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/ui/select'
import { Skeleton } from '@/shared/ui/skeleton'
import { canManageWorkspace } from '@/shared/lib/permissions'
import { updateWorkspace } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'
import { usePagesContext } from './pages-context'

export function PagesEmptyState() {
  const { t } = useTranslation()
  const { pages, loading } = usePagesContext()
  const workspace = useActiveWorkspace()
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const user = useAuthStore((s) => s.user)
  const manageAllowed = canManageWorkspace(user)

  const stats = useMemo(() => {
    const total = pages.length
    const published = pages.filter((p) => p.status === 'active').length
    const drafts = pages.filter((p) => p.status === 'draft').length
    return { total, published, drafts }
  }, [pages])

  const supportedLocales = ((workspace?.supported_locales ?? []).filter(Boolean))
  const defaultLocale = workspace?.default_locale ?? 'es'

  const handleLocaleChange = async (next: string | null) => {
    if (!workspace || !next || next === defaultLocale) return
    try {
      await updateWorkspace(workspace.id, { default_locale: next })
      await fetchWorkspaces()
      toast.success(t('common.saved', { defaultValue: 'Saved' }))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    }
  }

  return (
    <div className="cmp-pages-empty-state space-y-6 p-4 lg:p-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label={t('pages.stats.total', { defaultValue: 'Total' })}
          value={loading ? null : stats.total}
        />
        <StatCard
          label={t('pages.stats.published', { defaultValue: 'Published' })}
          value={loading ? null : stats.published}
        />
        <StatCard
          label={t('pages.stats.drafts', { defaultValue: 'Drafts' })}
          value={loading ? null : stats.drafts}
        />
      </div>

      <section className="rounded-lg border border-border bg-card p-6">
        <h2 className="text-base font-semibold text-foreground">
          {t('pages.generalOptions', { defaultValue: 'General options' })}
        </h2>

        <div className="mt-4 flex items-center gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
            <Globe className="h-5 w-5 text-muted-foreground" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">
              {t('pages.defaultLocaleTitle', { defaultValue: 'Default language' })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t('pages.defaultLocaleHint', {
                defaultValue:
                  'Workspace-wide source language: new content starts here, the public site falls back to it, and translations are made from it.',
              })}
            </p>
          </div>
          <Select
            value={defaultLocale}
            onValueChange={handleLocaleChange}
            disabled={!workspace || supportedLocales.length <= 1 || !manageAllowed}
          >
            <SelectTrigger className="w-32">
              <SelectValue>{defaultLocale.toUpperCase()}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {supportedLocales.map((loc) => (
                <SelectItem key={loc} value={loc}>
                  {loc.toUpperCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>
    </div>
  )
}

function StatCard({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="cmp-stat-card rounded-lg border border-border bg-card p-6 text-center">
      {value === null ? (
        <Skeleton className="mx-auto h-9 w-12" />
      ) : (
        <p className="text-3xl font-bold text-indigo-500">{value}</p>
      )}
      <p className="mt-1 text-sm text-muted-foreground">{label}</p>
    </div>
  )
}
