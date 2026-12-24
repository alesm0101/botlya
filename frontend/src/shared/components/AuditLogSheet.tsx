import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Activity, Filter, Languages, Pencil, Plus, RotateCcw, Trash, Trash2,
} from 'lucide-react'
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from '@/shared/ui/sheet'
import { Button } from '@/shared/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu'
import { Switch } from '@/shared/ui/switch'
import { Skeleton } from '@/shared/ui/skeleton'
import { listAuditLog, type AuditAction, type AuditLogEntry } from '@/shared/api/audit'
import { cn } from '@/shared/lib/utils'
import { userDisplayName } from '@/shared/lib/user'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The entity in scope. Backend expands "Page" to include all related
   *  PageTranslation / PageBlock / PageBlockTranslation rows; same for
   *  "Service" and "Post". Other model names match exactly. */
  modelName: string
  objectId: string | null
  /** Optional title shown above the timeline (e.g. the entity's name). */
  title?: string
  /** When provided, shown at the top of the sheet so the user always sees
   *  the entity's basic metadata even if no audit entries exist yet. */
  createdAt?: string
  updatedAt?: string
}

const ACTION_ICON: Record<AuditAction, React.ComponentType<{ className?: string }>> = {
  create: Plus,
  update: Pencil,
  delete: Trash,
  restore: RotateCcw,
  permanent_delete: Trash2,
  translate: Languages,
}

const ACTION_TONE: Record<AuditAction, string> = {
  create: 'text-emerald-600 bg-emerald-500/10',
  update: 'text-indigo-600 bg-indigo-500/10',
  delete: 'text-amber-600 bg-amber-500/10',
  restore: 'text-emerald-600 bg-emerald-500/10',
  permanent_delete: 'text-red-600 bg-red-500/10',
  translate: 'text-sky-600 bg-sky-500/10',
}

const ALL_ACTIONS: AuditAction[] = [
  'create', 'update', 'delete', 'restore', 'permanent_delete', 'translate',
]

const PARENT_MODEL_DESCENDANTS: Record<string, string[]> = {
  Page: ['Page', 'PageTranslation', 'PageBlock', 'PageBlockTranslation'],
  Service: ['Service', 'ServiceTranslation'],
  Post: ['Post', 'PostTranslation'],
}

type TimePreset = 'all' | '1d' | '7d' | '30d'
const TIME_PRESETS: TimePreset[] = ['all', '1d', '7d', '30d']

/** A metadata value as display text; non-string values (absent or malformed) show as empty. */
function metaText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function sinceFor(preset: TimePreset): string | undefined {
  if (preset === 'all') return undefined
  const ms = preset === '1d' ? 86_400_000
    : preset === '7d' ? 7 * 86_400_000
    : 30 * 86_400_000
  return new Date(Date.now() - ms).toISOString()
}

function formatRelative(iso: string, t: ReturnType<typeof useTranslation>['t']): string {
  const ms = Date.now() - new Date(iso).getTime()
  const min = Math.floor(ms / 60000)
  if (min < 1) return t('audit.justNow', { defaultValue: 'just now' })
  if (min < 60) return t('audit.minutesAgo', { count: min, defaultValue: '{{count}}m ago' })
  const hours = Math.floor(min / 60)
  if (hours < 24) return t('audit.hoursAgo', { count: hours, defaultValue: '{{count}}h ago' })
  const days = Math.floor(hours / 24)
  return t('audit.daysAgo', { count: days, defaultValue: '{{count}}d ago' })
}

function formatAbsolute(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
}

/** Display name of a real audit actor; never "System" — that label is only
 *  for entries without a user. */
function auditActorName(user: NonNullable<AuditLogEntry['user']>): string {
  return userDisplayName(user) || `#${user.id.slice(0, 8)}`
}

type Actor = NonNullable<AuditLogEntry['user']>

export function AuditLogSheet({
  open, onOpenChange, modelName, objectId, title, createdAt, updatedAt,
}: Props) {
  const { t, i18n } = useTranslation()
  const [entries, setEntries] = useState<AuditLogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [timePreset, setTimePreset] = useState<TimePreset>('all')
  const [actionFilter, setActionFilter] = useState<Set<AuditAction>>(new Set())
  const [modelFilter, setModelFilter] = useState<Set<string>>(new Set())
  const [userFilter, setUserFilter] = useState<string | null>(null)

  const availableModels = PARENT_MODEL_DESCENDANTS[modelName] ?? [modelName]

  const isFiltering =
    timePreset !== 'all' ||
    actionFilter.size > 0 ||
    modelFilter.size > 0 ||
    userFilter !== null

  // Reset filters whenever a different entity is opened.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional reset on objectId change
    setTimePreset('all')
    setActionFilter(new Set())
    setModelFilter(new Set())
    setUserFilter(null)
  }, [objectId])

  useEffect(() => {
    if (!open || !objectId) return
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data-fetch loading state
    setLoading(true)
    setError(null)
    listAuditLog({
      relatedTo: `${modelName}:${objectId}`,
      action: actionFilter.size > 0 ? Array.from(actionFilter) : undefined,
      modelName: modelFilter.size > 0 ? Array.from(modelFilter) : undefined,
      user: userFilter ?? undefined,
      since: sinceFor(timePreset),
    })
      .then((res) => {
        if (cancelled) return
        setEntries(res.results)
      })
      .catch(() => {
        if (cancelled) return
        setError(t('audit.loadError', { defaultValue: 'Could not load activity' }))
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [open, modelName, objectId, t, timePreset, actionFilter, modelFilter, userFilter])

  const grouped = useMemo(() => {
    const byDay = new Map<string, AuditLogEntry[]>()
    for (const e of entries) {
      const day = new Date(e.timestamp).toISOString().slice(0, 10)
      const list = byDay.get(day) ?? []
      list.push(e)
      byDay.set(day, list)
    }
    return Array.from(byDay.entries())
  }, [entries])

  // Every actor seen for this object, accumulated across fetches (filters
  // re-query the server, so `entries` alone would make labels — and the
  // filter options — change as you filter). Reset when the object changes.
  // "Adjust state during render" pattern instead of an effect.
  const objectKey = `${modelName}:${objectId}`
  const [actors, setActors] = useState<Map<string, Actor>>(() => new Map())
  const [actorsFor, setActorsFor] = useState(objectKey)
  const [actorsSeen, setActorsSeen] = useState<AuditLogEntry[] | null>(null)
  if (actorsFor !== objectKey) {
    setActorsFor(objectKey)
    setActors(new Map())
    // `entries` still holds the previous object's results until the new
    // fetch lands: mark them seen so they don't leak into the new map.
    setActorsSeen(entries)
  } else if (actorsSeen !== entries) {
    setActorsSeen(entries)
    const fresh = entries.filter((e) => e.user && !actors.has(e.user.id))
    if (fresh.length > 0) {
      const next = new Map(actors)
      for (const e of fresh) if (e.user) next.set(e.user.id, e.user)
      setActors(next)
    }
  }

  // Display label per actor id, with the email (or #id) appended when two
  // actors share a name — used by the filter AND the rows.
  const actorLabels = useMemo(() => {
    const names = new Map<string, string>()
    const counts = new Map<string, number>()
    for (const u of actors.values()) {
      const name = auditActorName(u)
      names.set(u.id, name)
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    const labels = new Map<string, string>()
    for (const [id, name] of names) {
      const u = actors.get(id)
      const suffix = u?.email && name !== u.email ? u.email : `#${id.slice(0, 8)}`
      labels.set(id, (counts.get(name) ?? 0) > 1 ? `${name} (${suffix})` : name)
    }
    return labels
  }, [actors])

  const usersInResults = useMemo(
    () => Array.from(actorLabels.entries()),
    [actorLabels],
  )

  const toggleSet = <T,>(setter: (fn: (prev: Set<T>) => Set<T>) => void, value: T) => {
    setter((prev) => {
      const next = new Set(prev)
      if (next.has(value)) next.delete(value)
      else next.add(value)
      return next
    })
  }

  const resetFilters = () => {
    setTimePreset('all')
    setActionFilter(new Set())
    setModelFilter(new Set())
    setUserFilter(null)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="cmp-audit-log-sheet w-full p-0 sm:!w-[33vw] sm:!max-w-none"
      >
        <SheetHeader className="border-b border-border p-4">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-muted-foreground" />
              {t('audit.activityTitle', { defaultValue: 'Activity' })}
            </SheetTitle>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="relative shrink-0"
                    aria-label={t('audit.filter.button', { defaultValue: 'Filter activity' })}
                  >
                    <Filter className="h-4 w-4" />
                    {isFiltering && (
                      <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-indigo-500" />
                    )}
                  </Button>
                }
              />
              <DropdownMenuContent align="end" sideOffset={6} className="w-64">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>
                    {t('audit.filter.timeLabel', { defaultValue: 'Time period' })}
                  </DropdownMenuLabel>
                  {TIME_PRESETS.map((p) => (
                    <DropdownMenuItem
                      key={p}
                      closeOnClick={false}
                      onClick={() => setTimePreset(p)}
                      className="flex items-center justify-between gap-3"
                    >
                      <span>
                        {t(`audit.filter.time.${p}`, { defaultValue: p })}
                      </span>
                      {timePreset === p && (
                        <span className="text-xs text-indigo-500">●</span>
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>

                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>
                    {t('audit.filter.actionLabel', { defaultValue: 'Action' })}
                  </DropdownMenuLabel>
                  {ALL_ACTIONS.map((a) => (
                    <DropdownMenuItem
                      key={a}
                      closeOnClick={false}
                      onClick={() => toggleSet(setActionFilter, a)}
                      className="flex items-center justify-between gap-3"
                    >
                      <span>{t(`audit.action.${a}`, { defaultValue: a })}</span>
                      <Switch checked={actionFilter.has(a)} className="pointer-events-none" />
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>

                {availableModels.length > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>
                        {t('audit.filter.modelLabel', { defaultValue: 'Type' })}
                      </DropdownMenuLabel>
                      {availableModels.map((m) => (
                        <DropdownMenuItem
                          key={m}
                          closeOnClick={false}
                          onClick={() => toggleSet(setModelFilter, m)}
                          className="flex items-center justify-between gap-3"
                        >
                          <span>{t(`audit.modelName.${m}`, { defaultValue: m })}</span>
                          <Switch checked={modelFilter.has(m)} className="pointer-events-none" />
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </>
                )}

                {usersInResults.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>
                        {t('audit.filter.userLabel', { defaultValue: 'User' })}
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        closeOnClick={false}
                        onClick={() => setUserFilter(null)}
                        className="flex items-center justify-between gap-3"
                      >
                        <span>{t('audit.filter.allUsers', { defaultValue: 'All users' })}</span>
                        {userFilter === null && (
                          <span className="text-xs text-indigo-500">●</span>
                        )}
                      </DropdownMenuItem>
                      {usersInResults.map(([id, name]) => (
                        <DropdownMenuItem
                          key={id}
                          closeOnClick={false}
                          onClick={() => setUserFilter(id)}
                          className="flex items-center justify-between gap-3"
                        >
                          <span className="truncate">{name}</span>
                          {userFilter === id && (
                            <span className="text-xs text-indigo-500">●</span>
                          )}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </>
                )}

                {isFiltering && (
                  <>
                    <DropdownMenuSeparator />
                    <button
                      type="button"
                      className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={resetFilters}
                    >
                      {t('audit.filter.reset', { defaultValue: 'Clear filters' })}
                    </button>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {title && (
            <SheetDescription className="truncate">{title}</SheetDescription>
          )}
        </SheetHeader>

        <div className="overflow-y-auto" style={{ maxHeight: 'calc(100vh - 80px)' }}>
          {(createdAt || updatedAt) && (
            <div className="space-y-1 border-b border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
              {createdAt && (
                <p title={formatAbsolute(createdAt, i18n.language)}>
                  <span className="font-semibold uppercase tracking-wide">
                    {t('audit.createdAtLabel', { defaultValue: 'Created' })}
                  </span>{' '}
                  {formatAbsolute(createdAt, i18n.language)}
                  {' · '}
                  {formatRelative(createdAt, t)}
                </p>
              )}
              {updatedAt && updatedAt !== createdAt && (
                <p title={formatAbsolute(updatedAt, i18n.language)}>
                  <span className="font-semibold uppercase tracking-wide">
                    {t('audit.updatedAtLabel', { defaultValue: 'Last updated' })}
                  </span>{' '}
                  {formatAbsolute(updatedAt, i18n.language)}
                  {' · '}
                  {formatRelative(updatedAt, t)}
                </p>
              )}
            </div>
          )}
          <div className="p-4">
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          ) : error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {isFiltering
                ? t('audit.emptyFiltered', {
                    defaultValue: 'No activity matches the current filters.',
                  })
                : t('audit.emptyHistorical', {
                    defaultValue: 'No detailed activity recorded yet. Activity tracking captures actions performed from now on.',
                  })}
            </p>
          ) : (
            <div className="space-y-6">
              {grouped.map(([day, dayEntries]) => (
                <div key={day} className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {new Date(day).toLocaleDateString(i18n.language, {
                      year: 'numeric', month: 'long', day: '2-digit',
                    })}
                  </p>
                  <ul className="space-y-3">
                    {dayEntries.map((e) => {
                      const Icon = ACTION_ICON[e.action]
                      return (
                        <li key={e.id} className="flex gap-3">
                          <div
                            className={cn(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                              ACTION_TONE[e.action],
                            )}
                          >
                            <Icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm">
                              <span className="font-medium text-foreground">
                                {e.user
                                  ? (actorLabels.get(e.user.id) ?? auditActorName(e.user))
                                  : t('audit.systemUser', { defaultValue: 'System' })}
                              </span>{' '}
                              <span className="text-muted-foreground">
                                {t(`audit.action.${e.action}`, { defaultValue: e.action })}
                              </span>
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide">
                                {t(`audit.modelName.${e.model_name}`, { defaultValue: e.model_name })}
                              </span>
                              {e.object_repr && (
                                <>
                                  {' '}
                                  <span className="text-muted-foreground/80">
                                    {e.object_repr}
                                  </span>
                                </>
                              )}
                            </p>
                            <p
                              className="text-xs text-muted-foreground"
                              title={formatAbsolute(e.timestamp, i18n.language)}
                            >
                              {formatRelative(e.timestamp, t)}
                            </p>
                            {Array.isArray(e.metadata.changed_fields) && e.metadata.changed_fields.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {(e.metadata.changed_fields as string[]).map((f) => (
                                  <span
                                    key={f}
                                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                                  >
                                    {f}
                                  </span>
                                ))}
                              </div>
                            )}
                            {e.action === 'translate' && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                {t('audit.translateMeta', {
                                  source: metaText(e.metadata.source_locale),
                                  target: metaText(e.metadata.target_locale),
                                  via: metaText(e.metadata.via),
                                  defaultValue: '{{source}} → {{target}} ({{via}})',
                                })}
                              </p>
                            )}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
