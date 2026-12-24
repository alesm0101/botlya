import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Globe, Plus, Trash } from 'lucide-react'
import { MobileBreadcrumbBar } from '@/shared/components/Breadcrumb'
import { Button } from '@/shared/ui/button'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/ui/select'
import { Skeleton } from '@/shared/ui/skeleton'
import { useUrlFlag } from '@/shared/hooks/useUrlFlag'
import { useUrlModal } from '@/shared/hooks/useUrlModal'
import { AuditLogSheet } from '@/shared/components/AuditLogSheet'
import { canDelete, canEdit } from '@/shared/lib/permissions'
import {
  deleteService, listServiceCategories, listServices, updateService,
  type Service, type ServiceCategory,
} from '@/shared/api/services'
import { updateWorkspace } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'
import { ServiceDialog } from './components/ServiceDialog'
import { ServiceRow } from './components/ServiceRow'
import { ServicesFilterBar } from './components/ServicesFilterBar'
import { ServicesConfirmDialogs } from './components/ServicesConfirmDialogs'
import { ALL_SERVICE_STATUSES, type ServiceStatus } from './components/services-filters-shared'

function serviceName(s: Service, defaultLocale: string): string {
  const preferred = s.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? s.translations[0]?.name ?? ''
}
function categoryName(c: ServiceCategory, defaultLocale: string): string {
  const preferred = c.translations.find((t) => t.locale === defaultLocale)
  return preferred?.name ?? c.translations[0]?.name ?? '(untitled)'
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
  const supportedLocales = ((workspace?.supported_locales ?? []).filter(Boolean))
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
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<Set<ServiceStatus>>(new Set(ALL_SERVICE_STATUSES))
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
      if (statusFilter.size !== ALL_SERVICE_STATUSES.length && !statusFilter.has(s.status)) return false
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
  }, [services, search, statusFilter, categoryFilter, staleOnly])

  const isFiltering =
    statusFilter.size !== ALL_SERVICE_STATUSES.length || categoryFilter.size > 0 || staleOnly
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

  // Group filteredServices by category. Categories appear in their manual
  // order (categories.sort by .order/created_at); services without a
  // category go in the trailing "Sin categoría" group.
  const groups = useMemo<Array<[string | null, Service[]]>>(() => {
    const groupedMap = new Map<string | null, Service[]>()
    for (const s of filteredServices) {
      const key = s.category ?? null
      const list = groupedMap.get(key) ?? []
      list.push(s)
      groupedMap.set(key, list)
    }
    const sortedCategoryIds = categories
      .toSorted((a, b) => a.order - b.order || (a.created_at < b.created_at ? -1 : 1))
      .flatMap((c) => groupedMap.has(c.id) ? [c.id] : [])
    const result: Array<[string | null, Service[]]> = sortedCategoryIds.map(
      (id) => [id, groupedMap.get(id) as Service[]],
    )
    if (groupedMap.has(null)) result.push([null, groupedMap.get(null) as Service[]])
    return result
  }, [filteredServices, categories])

  // Reorder is only meaningful when the full list is visible.
  const reorderEnabled = !isFiltering && !search.trim()

  return (
    <div className="cmp-services-list-page">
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

        <ServicesFilterBar
          search={search}
          setSearch={setSearch}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          categoryFilter={categoryFilter}
          setCategoryFilter={setCategoryFilter}
          staleOnly={staleOnly}
          setStaleOnly={setStaleOnly}
          categories={categories}
          defaultLocale={defaultLocale}
        />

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
              {groups.map(([catId, rows], groupIdx) => {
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
                        // First/last positions are per-bucket (category × is_featured)
                        // because manual order ranks within a bucket only.
                        const sameBucket = filteredServices.filter(
                          (x) => x.category === s.category && x.is_featured === s.is_featured,
                        )
                        const positionInBucket = sameBucket.findIndex((x) => x.id === s.id)
                        return (
                          <ServiceRow
                            key={s.id}
                            service={s}
                            category={s.category ? categoriesById[s.category] : null}
                            defaultLocale={defaultLocale}
                            isFirstInBucket={positionInBucket === 0}
                            isLastInBucket={positionInBucket === sameBucket.length - 1}
                            reorderEnabled={reorderEnabled}
                            editAllowed={editAllowed}
                            deleteAllowed={deleteAllowed}
                            saving={savingIds.has(s.id)}
                            onToggleActive={handleToggleActive}
                            onToggleFeatured={handleToggleFeatured}
                            onMove={handleMove}
                            onToggleArchived={handleToggleArchived}
                            onRequestDelete={setPendingDelete}
                            onViewActivity={(id) => activityModal.openModal({ modalId: id })}
                          />
                        )
                      })}
                    </ul>
                  </div>
                )
              })}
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

      <ServicesConfirmDialogs
        defaultLocale={defaultLocale}
        pendingDelete={pendingDelete}
        pendingDeactivate={pendingDeactivate}
        pendingActivate={pendingActivate}
        onCancelDelete={() => setPendingDelete(null)}
        onCancelDeactivate={() => setPendingDeactivate(null)}
        onCancelActivate={() => setPendingActivate(null)}
        onConfirmDelete={handleDelete}
        onConfirmDeactivate={(s) => void applyStatusChange(s, 'draft')}
        onConfirmActivate={(s) => void applyStatusChange(s, 'active')}
      />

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
