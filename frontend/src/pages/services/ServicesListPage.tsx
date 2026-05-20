import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Activity, Archive, ArchiveRestore, ChevronDown, ChevronUp, Filter, Globe, MoreHorizontal, Pencil, Plus, Search, Star, Trash, Trash2 } from 'lucide-react'
import { MobileBreadcrumbBar } from '@/components/layout/Breadcrumb'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useUrlFlag } from '@/hooks/useUrlFlag'
import { useUrlModal } from '@/hooks/useUrlModal'
import { AuditLogSheet } from '@/components/AuditLogSheet'
import { canDelete, canEdit } from '@/lib/permissions'
import {
  deleteService, listServiceCategories, listServices, updateService,
  type Service, type ServiceCategory,
} from '@/lib/services'
import { updateWorkspace } from '@/lib/workspaces'
import { useAuthStore } from '@/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/stores/workspace'
import { ServiceDialog } from './components/ServiceDialog'

function serviceName(s: Service, defaultLocale: string): string {
  const preferred = s.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? s.translations[0]?.name ?? ''
}
function categoryName(c: ServiceCategory, defaultLocale: string): string {
  const preferred = c.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? c.translations[0]?.name ?? '(untitled)'
}

function formatRelative(iso: string, t: (key: string, opts?: Record<string, unknown>) => string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const min = Math.floor(ms / 60000)
  if (min < 1) return t('audit.justNow', { defaultValue: 'just now' })
  if (min < 60) return t('audit.minutesAgo', { count: min, defaultValue: '{{count}}m ago' })
  const hours = Math.floor(min / 60)
  if (hours < 24) return t('audit.hoursAgo', { count: hours, defaultValue: '{{count}}h ago' })
  const days = Math.floor(hours / 24)
  return t('audit.daysAgo', { count: days, defaultValue: '{{count}}d ago' })
}

export function ServicesListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const editAllowed = canEdit(user)
  const deleteAllowed = canDelete(user)
  const workspace = useActiveWorkspace()
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeId)
  const defaultLocale = workspace?.default_locale ?? 'es'
  const supportedLocales = ((workspace?.supported_locales ?? []).filter(Boolean) as string[])
    .sort((a, b) => {
      if (a === defaultLocale) return -1
      if (b === defaultLocale) return 1
      return a.localeCompare(b)
    })

  const [services, setServices] = useState<Service[]>([])
  const [categories, setCategories] = useState<ServiceCategory[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Service | null>(null)
  const [pendingDeactivate, setPendingDeactivate] = useState<Service | null>(null)
  const [pendingActivate, setPendingActivate] = useState<Service | null>(null)
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set())
  const ALL_STATUSES = ['draft', 'active', 'archived'] as const
  type ServiceStatus = (typeof ALL_STATUSES)[number]
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<Set<ServiceStatus>>(new Set(ALL_STATUSES))
  const [categoryFilter, setCategoryFilter] = useState<Set<string>>(new Set())
  const [staleOnly, setStaleOnly] = useState(false)

  const newModal = useUrlFlag('new')
  const activityModal = useUrlModal('activity')

  const refetch = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [s, c] = await Promise.all([listServices(), listServiceCategories()])
      setServices(s)
      setCategories(c)
    } catch (err: unknown) {
      // Surface the backend error (typically a localized 403 from apiFetch)
      // instead of falling through to the "no services yet" empty state,
      // which would mislead the user about why the list is empty.
      const apiError = err as { detail?: string }
      setLoadError(apiError.detail ?? t('services.loadError', { defaultValue: 'Could not load services' }))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => { void refetch() }, [refetch, activeWorkspaceId])

  const stats = useMemo(() => ({
    total: services.length,
    active: services.filter((s) => s.status === 'active').length,
    drafts: services.filter((s) => s.status === 'draft').length,
  }), [services])

  const categoriesById = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c])),
    [categories],
  )

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase()
    return services.filter((s) => {
      if (statusFilter.size !== ALL_STATUSES.length && !statusFilter.has(s.status as ServiceStatus)) return false
      if (categoryFilter.size > 0) {
        const key = s.category ?? '__none__'
        if (!categoryFilter.has(key)) return false
      }
      if (staleOnly && !s.translations.some((tr) => tr.translation_status === 'stale')) return false
      if (q) {
        const matchesText = s.translations.some(
          (tr) => tr.name.toLowerCase().includes(q) || tr.slug.toLowerCase().includes(q),
        )
        if (!matchesText) return false
      }
      return true
    })
  }, [services, search, statusFilter, categoryFilter, staleOnly, ALL_STATUSES.length])

  const isFiltering =
    statusFilter.size !== ALL_STATUSES.length || categoryFilter.size > 0 || staleOnly
  const filtered = filteredServices.length !== services.length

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

  const handleToggleArchived = async (s: Service) => {
    const next = s.status === 'archived' ? 'draft' : 'archived'
    setSavingIds((prev) => { const n = new Set(prev); n.add(s.id); return n })
    try {
      const updated = await updateService(s.id, { status: next })
      setServices((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
      toast.success(next === 'archived'
        ? t('services.archivedToast', { defaultValue: 'Service archived' })
        : t('services.unarchivedToast', { defaultValue: 'Service unarchived' }))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSavingIds((prev) => { const n = new Set(prev); n.delete(s.id); return n })
    }
  }

  const handleToggleFeatured = async (s: Service) => {
    setSavingIds((prev) => { const n = new Set(prev); n.add(s.id); return n })
    try {
      const updated = await updateService(s.id, { is_featured: !s.is_featured })
      setServices((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
      toast.success(updated.is_featured
        ? t('services.featured.markedToast', { defaultValue: 'Marked as featured' })
        : t('services.featured.unmarkedToast', { defaultValue: 'Unmarked as featured' }))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSavingIds((prev) => { const n = new Set(prev); n.delete(s.id); return n })
    }
  }

  const handleMove = async (service: Service, delta: -1 | 1) => {
    // Manual order applies WITHIN a (category, is_featured) bucket. The
    // Meta.ordering groups by category first, then featured, then manual
    // order. Reordering can't move a service across categories or buckets.
    const bucket = services
      .filter((s) => s.category === service.category && s.is_featured === service.is_featured)
      .sort(
        (a, b) =>
          a.order - b.order ||
          (a.created_at < b.created_at ? -1 : 1),
      )
    const idx = bucket.findIndex((s) => s.id === service.id)
    const targetIdx = idx + delta
    if (targetIdx < 0 || targetIdx >= bucket.length) return

    const reordered = [...bucket]
    ;[reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]]
    const updates = reordered.flatMap((s, i) =>
      s.order !== i ? [{ service: s, newOrder: i }] : [],
    )

    const affectedIds = new Set(updates.map((u) => u.service.id))
    setSavingIds((prev) => new Set([...prev, ...affectedIds]))
    try {
      const results = await Promise.all(
        updates.map((u) => updateService(u.service.id, { order: u.newOrder })),
      )
      const byId = new Map(results.map((r) => [r.id, r]))
      setServices((prev) => prev.map((s) => byId.get(s.id) ?? s))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
      void refetch()
    } finally {
      setSavingIds((prev) => {
        const n = new Set(prev)
        affectedIds.forEach((id) => n.delete(id))
        return n
      })
    }
  }

  const applyStatusChange = async (s: Service, next: 'active' | 'draft') => {
    setSavingIds((prev) => { const n = new Set(prev); n.add(s.id); return n })
    try {
      const updated = await updateService(s.id, { status: next })
      setServices((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
    } catch {
      toast.error(t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSavingIds((prev) => { const n = new Set(prev); n.delete(s.id); return n })
    }
  }

  const handleToggleActive = (s: Service) => {
    if (s.status === 'active') {
      setPendingDeactivate(s)
      return
    }
    const hasUnpublished = s.translations.some((tr) => tr.translation_status !== 'published')
    if (hasUnpublished) {
      setPendingActivate(s)
      return
    }
    void applyStatusChange(s, 'active')
  }

  const handleDelete = async () => {
    if (!pendingDelete) return
    try {
      await deleteService(pendingDelete.id)
      setServices((prev) => prev.filter((s) => s.id !== pendingDelete.id))
      toast.success(t('services.deleted', { defaultValue: 'Service deleted' }))
    } catch {
      toast.error(t('common.deleteError', { defaultValue: 'Could not delete' }))
    } finally {
      setPendingDelete(null)
    }
  }

  return (
    <div>
      <MobileBreadcrumbBar />
      <div className="p-4 lg:p-6 space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-foreground">
              {t('services.title', { defaultValue: 'Services' })}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('services.subtitle', {
                defaultValue: 'Manage the services of {{workspace}}',
                workspace: workspace?.name ?? '',
              })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate('/services/trash')}>
              <Trash className="mr-1 h-4 w-4" />
              {t('services.trashLink', { defaultValue: 'Trash' })}
            </Button>
            {editAllowed && (
              <Button onClick={() => newModal.openFlag()}>
                <Plus className="mr-1 h-4 w-4" />
                {t('services.newService', { defaultValue: 'New service' })}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatCard
            label={t('services.stats.total', { defaultValue: 'Total' })}
            value={loading ? null : stats.total}
          />
          <StatCard
            label={t('services.stats.active', { defaultValue: 'Active' })}
            value={loading ? null : stats.active}
          />
          <StatCard
            label={t('services.stats.drafts', { defaultValue: 'Drafts' })}
            value={loading ? null : stats.drafts}
          />
        </div>

        <section className="rounded-lg border border-border bg-card p-6">
          <h2 className="text-base font-semibold text-foreground">
            {t('services.generalOptions', { defaultValue: 'General options' })}
          </h2>
          <div className="mt-4 flex items-center gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
              <Globe className="h-5 w-5 text-muted-foreground" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">
                {t('services.defaultLocaleTitle', { defaultValue: 'Default language' })}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('services.defaultLocaleHint', {
                  defaultValue:
                    'Workspace-wide source language: new content starts here, the public site falls back to it, and translations are made from it.',
                })}
              </p>
            </div>
            <Select
              value={defaultLocale}
              onValueChange={handleLocaleChange}
              disabled={!workspace || supportedLocales.length <= 1}
            >
              <SelectTrigger className="w-32">
                <SelectValue>{defaultLocale.toUpperCase()}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {supportedLocales.map((loc) => (
                  <SelectItem key={loc} value={loc}>{loc.toUpperCase()}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('services.searchPlaceholder', { defaultValue: 'Search by name or slug…' })}
              className="pl-8"
            />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  size="icon"
                  className="relative shrink-0"
                  aria-label={t('services.filter.button', { defaultValue: 'Filter' })}
                >
                  <Filter className="h-4 w-4" />
                  {isFiltering && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-indigo-500" />
                  )}
                </Button>
              }
            />
            <DropdownMenuContent align="end" sideOffset={6} className="w-64">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {t('services.filter.statusLabel', { defaultValue: 'Status' })}
                </DropdownMenuLabel>
                {ALL_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    closeOnClick={false}
                    onClick={() => {
                      setStatusFilter((prev) => {
                        const next = new Set(prev)
                        if (next.has(s)) next.delete(s)
                        else next.add(s)
                        return next
                      })
                    }}
                    className="flex items-center justify-between gap-3"
                  >
                    <span>{t(`services.status.${s}`, { defaultValue: s })}</span>
                    <Switch checked={statusFilter.has(s)} className="pointer-events-none" />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {t('services.filter.categoryLabel', { defaultValue: 'Categories' })}
                </DropdownMenuLabel>
                <DropdownMenuItem
                  closeOnClick={false}
                  onClick={() => {
                    setCategoryFilter((prev) => {
                      const next = new Set(prev)
                      if (next.has('__none__')) next.delete('__none__')
                      else next.add('__none__')
                      return next
                    })
                  }}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="italic">
                    {t('services.fields.noCategory', { defaultValue: '(no category)' })}
                  </span>
                  <Switch checked={categoryFilter.has('__none__')} className="pointer-events-none" />
                </DropdownMenuItem>
                {categories.map((c) => (
                  <DropdownMenuItem
                    key={c.id}
                    closeOnClick={false}
                    onClick={() => {
                      setCategoryFilter((prev) => {
                        const next = new Set(prev)
                        if (next.has(c.id)) next.delete(c.id)
                        else next.add(c.id)
                        return next
                      })
                    }}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="truncate">{categoryName(c, defaultLocale)}</span>
                    <Switch checked={categoryFilter.has(c.id)} className="pointer-events-none" />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {t('services.filter.translationsLabel', { defaultValue: 'Translations' })}
                </DropdownMenuLabel>
                <DropdownMenuItem
                  closeOnClick={false}
                  onClick={() => setStaleOnly((v) => !v)}
                  className="flex items-center justify-between gap-3"
                >
                  <span>{t('services.filter.staleOnly', { defaultValue: 'With stale translations' })}</span>
                  <Switch checked={staleOnly} className="pointer-events-none" />
                </DropdownMenuItem>
              </DropdownMenuGroup>
              {isFiltering && (
                <>
                  <DropdownMenuSeparator />
                  <button
                    type="button"
                    className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => {
                      setStatusFilter(new Set(ALL_STATUSES))
                      setCategoryFilter(new Set())
                      setStaleOnly(false)
                    }}
                  >
                    {t('services.filter.reset', { defaultValue: 'Clear filters' })}
                  </button>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="rounded-lg border border-border bg-card">
          {loading ? (
            <div className="space-y-2 p-4">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : loadError ? (
            <div className="p-8 text-center text-sm text-destructive">{loadError}</div>
          ) : services.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t('services.empty', { defaultValue: 'No services yet. Create your first one.' })}
            </div>
          ) : filteredServices.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {t('services.noResults', {
                defaultValue: 'No services match the current filters.',
              })}
            </div>
          ) : (
            <div>
              {filtered && (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  {t('services.filterCount', {
                    shown: filteredServices.length,
                    total: services.length,
                    defaultValue: 'Showing {{shown}} of {{total}}',
                  })}
                </p>
              )}
              {(() => {
                // Group filteredServices by category. Categories appear in
                // their manual order (categories.sort by .order/created_at);
                // services without a category go in the trailing "Sin categoría"
                // group.
                const groupedMap = new Map<string | null, Service[]>()
                for (const s of filteredServices) {
                  const key = s.category ?? null
                  const list = groupedMap.get(key) ?? []
                  list.push(s)
                  groupedMap.set(key, list)
                }
                // Sort group keys: real categories first by their order, then null last.
                const sortedCategoryIds = categories
                  .toSorted((a, b) => a.order - b.order || (a.created_at < b.created_at ? -1 : 1))
                  .flatMap((c) => groupedMap.has(c.id) ? [c.id] : [])
                const groups: Array<[string | null, Service[]]> = sortedCategoryIds.map(
                  (id) => [id, groupedMap.get(id) as Service[]],
                )
                if (groupedMap.has(null)) {
                  groups.push([null, groupedMap.get(null) as Service[]])
                }

                return groups.map(([catId, rows], groupIdx) => {
                  const category = catId ? categoriesById[catId] : null
                  const groupLabel = category
                    ? categoryName(category, defaultLocale)
                    : t('services.uncategorized', { defaultValue: 'Without category' })
                  return (
                    <div key={catId ?? '__none__'} className={groupIdx > 0 ? 'mt-3' : ''}>
                      <div className="flex items-center gap-2 border-y border-border bg-indigo-500/10 px-3 py-2.5">
                        <span aria-hidden className="h-4 w-1 rounded-full bg-indigo-500" />
                        <h3 className="text-sm font-semibold text-foreground">
                          {groupLabel}
                        </h3>
                        <span className="text-xs font-medium text-muted-foreground">
                          {rows.length}
                        </span>
                      </div>
                      <ul className="divide-y divide-border">
                        {rows.map((s) => {
                const name = serviceName(s, defaultLocale) || '(untitled)'
                const cat = s.category ? categoriesById[s.category] : null
                // Reorder is only meaningful when we see the full unfiltered list;
                // hide the chevrons when search/filter narrows the view.
                const reorderEnabled = !isFiltering && !search.trim()
                // Compute first/last within the same (category, is_featured)
                // bucket since ordering is per-bucket. Reorder can only swap
                // adjacent siblings within the same bucket.
                const sameBucket = filteredServices.filter(
                  (x) => x.category === s.category && x.is_featured === s.is_featured,
                )
                const positionInBucket = sameBucket.findIndex((x) => x.id === s.id)
                const isFirstInBucket = positionInBucket === 0
                const isLastInBucket = positionInBucket === sameBucket.length - 1
                const sortedTranslations = s.translations.toSorted((a, b) => {
                  if (a.locale === defaultLocale) return -1
                  if (b.locale === defaultLocale) return 1
                  return a.locale.localeCompare(b.locale)
                })
                return (
                  <li
                    key={s.id}
                    className="flex cursor-pointer items-center gap-3 p-3 transition-colors hover:bg-accent/50"
                    onClick={() => navigate(`/services/${s.id}`)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/services/${s.id}`) } }}
                    role="button"
                    tabIndex={0}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{name}</p>
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        {cat && <span className="truncate">{categoryName(cat, defaultLocale)}</span>}
                        {cat && <span aria-hidden>·</span>}
                        <span>
                          {t('audit.updatedAt', {
                            when: formatRelative(s.updated_at, t),
                            defaultValue: 'Updated {{when}}',
                          })}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {sortedTranslations.map((tr) => (
                        <Badge
                          key={tr.locale}
                          variant={tr.translation_status === 'published' ? 'outline' : 'secondary'}
                          className={
                            tr.translation_status === 'published'
                              ? 'text-xs'
                              : 'text-xs opacity-60'
                          }
                          title={t(`services.translationStatus.${tr.translation_status}`, {
                            defaultValue: tr.translation_status,
                          })}
                        >
                          {tr.locale.toUpperCase()}
                          {tr.translation_status === 'stale' && (
                            <span className="ml-0.5 text-amber-500">⚠</span>
                          )}
                        </Badge>
                      ))}
                    </div>
                    {s.status === 'archived' ? (
                      <Badge variant="secondary" className="shrink-0 capitalize">
                        {t('services.status.archived', { defaultValue: 'Archived' })}
                      </Badge>
                    ) : (
                      <div
                        className="flex shrink-0 items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        role="presentation"
                      >
                        <Switch
                          checked={s.status === 'active'}
                          onCheckedChange={() => handleToggleActive(s)}
                          disabled={!editAllowed || savingIds.has(s.id)}
                          aria-label={t('services.fields.active', { defaultValue: 'Active' })}
                        />
                        <span className="text-xs text-muted-foreground">
                          {t(`services.status.${s.status}`, { defaultValue: s.status })}
                        </span>
                      </div>
                    )}
                    {editAllowed && (
                      <div
                        className="flex shrink-0 items-center"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        role="presentation"
                      >
                        <Button
                          variant="ghost" size="icon-sm"
                          disabled={savingIds.has(s.id)}
                          onClick={() => handleToggleFeatured(s)}
                          aria-label={s.is_featured
                            ? t('services.featured.unmark', { defaultValue: 'Unmark as featured' })
                            : t('services.featured.mark', { defaultValue: 'Mark as featured' })}
                          title={s.is_featured
                            ? t('services.featured.unmark', { defaultValue: 'Unmark as featured' })
                            : t('services.featured.mark', { defaultValue: 'Mark as featured' })}
                        >
                          <Star
                            className={s.is_featured
                              ? 'h-4 w-4 fill-amber-400 text-amber-400'
                              : 'h-4 w-4 text-muted-foreground'}
                          />
                        </Button>
                        {reorderEnabled && (
                          <>
                            <Button
                              variant="ghost" size="icon-sm"
                              disabled={isFirstInBucket || savingIds.has(s.id)}
                              onClick={() => handleMove(s, -1)}
                              aria-label={t('services.moveUp', { defaultValue: 'Move up' })}
                            >
                              <ChevronUp className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost" size="icon-sm"
                              disabled={isLastInBucket || savingIds.has(s.id)}
                              onClick={() => handleMove(s, 1)}
                              aria-label={t('services.moveDown', { defaultValue: 'Move down' })}
                            >
                              <ChevronDown className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                    {(editAllowed || deleteAllowed) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost" size="icon-sm"
                              aria-label={t('common.actions', { defaultValue: 'Actions' })}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end" sideOffset={6} className="w-44">
                          {editAllowed && (
                            <DropdownMenuItem
                              onClick={(e) => { e.stopPropagation(); navigate(`/services/${s.id}?edit=1`) }}
                            >
                              <Pencil />
                              {t('common.edit', { defaultValue: 'Edit' })}
                            </DropdownMenuItem>
                          )}
                          {editAllowed && (
                            <DropdownMenuItem
                              onClick={(e) => { e.stopPropagation(); activityModal.openModal({ modalId: s.id }) }}
                            >
                              <Activity />
                              {t('audit.viewActivity', { defaultValue: 'View activity' })}
                            </DropdownMenuItem>
                          )}
                          {editAllowed && (
                            <DropdownMenuItem
                              onClick={(e) => { e.stopPropagation(); void handleToggleArchived(s) }}
                            >
                              {s.status === 'archived' ? <ArchiveRestore /> : <Archive />}
                              {s.status === 'archived'
                                ? t('services.status.unarchive', { defaultValue: 'Unarchive' })
                                : t('services.status.archive', { defaultValue: 'Archive' })}
                            </DropdownMenuItem>
                          )}
                          {deleteAllowed && (
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={(e) => { e.stopPropagation(); setPendingDelete(s) }}
                            >
                              <Trash2 />
                              {t('common.delete', { defaultValue: 'Delete' })}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </li>
                )
              })}
                      </ul>
                    </div>
                  )
                })
              })()}
            </div>
          )}
        </div>
      </div>

      {editAllowed && newModal.open && (
        <ServiceDialog
          open
          onClose={() => newModal.closeFlag()}
          mode={{ kind: 'create' }}
          defaultLocale={defaultLocale}
          categories={categories}
          onSaved={refetch}
        />
      )}

      <AlertDialog
        open={pendingDeactivate !== null}
        onOpenChange={(o) => !o && setPendingDeactivate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.confirmUnpublishTitle', { defaultValue: 'Unpublish this service?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.confirmUnpublishAllLocalesDescription', {
                defaultValue:
                  'The service will be hidden from the public site in every language. Per-locale publish state is preserved — when you reactivate the service, only translations marked as published will be visible again.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingDeactivate
                setPendingDeactivate(null)
                if (target) void applyStatusChange(target, 'draft')
              }}
            >
              {t('services.confirmUnpublishAction', { defaultValue: 'Unpublish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingActivate !== null}
        onOpenChange={(o) => !o && setPendingActivate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.confirmActivateTitle', { defaultValue: 'Publish this service?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.confirmActivateDescription', {
                defaultValue:
                  'Only translations marked as published will be visible publicly. Drafts stay hidden until you publish them per language.',
              })}
            </AlertDialogDescription>
            {pendingActivate && (() => {
              const visible = pendingActivate.translations.flatMap((tr) =>
                tr.translation_status === 'published' ? [tr.locale.toUpperCase()] : [],
              )
              const hidden = pendingActivate.translations.flatMap((tr) =>
                tr.translation_status !== 'published' ? [`${tr.locale.toUpperCase()} (${tr.translation_status})`] : [],
              )
              return (
                <div className="space-y-1.5 text-sm text-muted-foreground">
                  <p>
                    <span className="font-medium text-foreground">
                      {t('services.confirmActivateVisible', { defaultValue: 'Will be visible:' })}
                    </span>{' '}
                    <span className="font-mono">{visible.length > 0 ? visible.join(', ') : '—'}</span>
                  </p>
                  <p>
                    <span className="font-medium text-foreground">
                      {t('services.confirmActivateHidden', { defaultValue: 'Will stay hidden:' })}
                    </span>{' '}
                    <span className="font-mono">{hidden.length > 0 ? hidden.join(', ') : '—'}</span>
                  </p>
                </div>
              )
            })()}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const target = pendingActivate
                setPendingActivate(null)
                if (target) void applyStatusChange(target, 'active')
              }}
            >
              {t('services.confirmActivateAction', { defaultValue: 'Publish' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pendingDelete !== null} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('services.confirmDeleteTitle', { defaultValue: 'Move this service to trash?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('services.confirmDeleteDescription', {
                name: pendingDelete ? serviceName(pendingDelete, defaultLocale) : '',
                defaultValue: '"{{name}}" will be moved to the trash. You can restore it within 30 days from /services/trash; after that it will be permanently deleted.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>
              {t('common.delete', { defaultValue: 'Delete' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AuditLogSheet
        open={activityModal.open}
        onOpenChange={(o) => !o && activityModal.closeModal()}
        modelName="Service"
        objectId={activityModal.modalId}
        title={(() => {
          const s = services.find((svc) => svc.id === activityModal.modalId)
          return s ? serviceName(s, defaultLocale) : undefined
        })()}
        createdAt={services.find((s) => s.id === activityModal.modalId)?.created_at}
        updatedAt={services.find((s) => s.id === activityModal.modalId)?.updated_at}
      />
    </div>
  )
}

function StatCard({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-lg border border-border bg-card p-6 text-center">
      {value === null ? (
        <Skeleton className="mx-auto h-9 w-12" />
      ) : (
        <p className="text-3xl font-bold text-indigo-500">{value}</p>
      )}
      <p className="mt-1 text-sm text-muted-foreground">{label}</p>
    </div>
  )
}
