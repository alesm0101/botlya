import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  Activity, Archive, ArchiveRestore, ChevronDown, ChevronUp,
  MoreHorizontal, Pencil, Star, Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import type { Service, ServiceCategory } from '@/lib/services'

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

interface Props {
  service: Service
  category: ServiceCategory | null
  defaultLocale: string
  isFirstInBucket: boolean
  isLastInBucket: boolean
  reorderEnabled: boolean
  editAllowed: boolean
  deleteAllowed: boolean
  saving: boolean
  onToggleActive: (s: Service) => void
  onToggleFeatured: (s: Service) => void
  onMove: (s: Service, delta: -1 | 1) => void
  onToggleArchived: (s: Service) => void
  onRequestDelete: (s: Service) => void
  onViewActivity: (id: string) => void
}

export function ServiceRow({
  service: s, category: cat, defaultLocale,
  isFirstInBucket, isLastInBucket, reorderEnabled,
  editAllowed, deleteAllowed, saving,
  onToggleActive, onToggleFeatured, onMove,
  onToggleArchived, onRequestDelete, onViewActivity,
}: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const name = serviceName(s, defaultLocale) || '(untitled)'
  const sortedTranslations = s.translations.toSorted((a, b) => {
    if (a.locale === defaultLocale) return -1
    if (b.locale === defaultLocale) return 1
    return a.locale.localeCompare(b.locale)
  })

  return (
    <li className="cmp-service-row flex items-center transition-colors hover:bg-accent/50">
      {/* Navigable area — title + meta + translation badges + (optional) archived
          pill. Native <a> means cmd-click / right-click / middle-click all work
          and screen readers announce as link. */}
      <Link
        to={`/services/${s.id}`}
        className="flex min-w-0 flex-1 items-center gap-3 p-3"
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
        {s.status === 'archived' && (
          <Badge variant="secondary" className="shrink-0 capitalize">
            {t('services.status.archived', { defaultValue: 'Archived' })}
          </Badge>
        )}
      </Link>

      {/* Interactive controls — siblings of <Link>, so clicks here never
          trigger navigation. No stopPropagation wrappers needed. */}
      <div className="flex shrink-0 items-center gap-2 pr-3">
        {s.status !== 'archived' && (
          <div className="flex items-center gap-2">
            <Switch
              checked={s.status === 'active'}
              onCheckedChange={() => onToggleActive(s)}
              disabled={!editAllowed || saving}
              aria-label={t('services.fields.active', { defaultValue: 'Active' })}
            />
            <span className="text-xs text-muted-foreground">
              {t(`services.status.${s.status}`, { defaultValue: s.status })}
            </span>
          </div>
        )}
        {editAllowed && (
          <div className="flex items-center">
            <Button
              variant="ghost" size="icon-sm"
              disabled={saving}
              onClick={() => onToggleFeatured(s)}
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
                  disabled={isFirstInBucket || saving}
                  onClick={() => onMove(s, -1)}
                  aria-label={t('services.moveUp', { defaultValue: 'Move up' })}
                >
                  <ChevronUp className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost" size="icon-sm"
                  disabled={isLastInBucket || saving}
                  onClick={() => onMove(s, 1)}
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
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" sideOffset={6} className="w-44">
              {editAllowed && (
                <DropdownMenuItem onClick={() => navigate(`/services/${s.id}?edit=1`)}>
                  <Pencil />
                  {t('common.edit', { defaultValue: 'Edit' })}
                </DropdownMenuItem>
              )}
              {editAllowed && (
                <DropdownMenuItem onClick={() => onViewActivity(s.id)}>
                  <Activity />
                  {t('audit.viewActivity', { defaultValue: 'View activity' })}
                </DropdownMenuItem>
              )}
              {editAllowed && (
                <DropdownMenuItem onClick={() => onToggleArchived(s)}>
                  {s.status === 'archived' ? <ArchiveRestore /> : <Archive />}
                  {s.status === 'archived'
                    ? t('services.status.unarchive', { defaultValue: 'Unarchive' })
                    : t('services.status.archive', { defaultValue: 'Archive' })}
                </DropdownMenuItem>
              )}
              {deleteAllowed && (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => onRequestDelete(s)}
                >
                  <Trash2 />
                  {t('common.delete', { defaultValue: 'Delete' })}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  )
}
