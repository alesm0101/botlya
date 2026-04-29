import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Page } from '@/lib/pages'
import type { PageTreeNode } from '@/lib/page-tree'
import { displayTitle } from '@/lib/page-tree'
import { cn } from '@/lib/utils'

interface Props {
  node: PageTreeNode
  expanded: Set<string>
  currentPageId: string | null
  defaultLocale: string
  onToggleExpand: (id: string) => void
  onToggleActive: (page: Page) => void
  onMoveUp: (page: Page) => void
  onMoveDown: (page: Page) => void
  onDelete: (page: Page) => void
  onAddChild: (page: Page) => void
  onShowActivity: (page: Page) => void
  canEdit: boolean
  canDelete: boolean
  canViewActivity: boolean
  isFirstSibling: boolean
  isLastSibling: boolean
  isSaving: (id: string) => boolean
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

export function PageTreeRow({
  node,
  expanded,
  currentPageId,
  defaultLocale,
  onToggleExpand,
  onToggleActive,
  onMoveUp,
  onMoveDown,
  onDelete,
  onAddChild,
  onShowActivity,
  canEdit,
  canDelete,
  canViewActivity,
  isFirstSibling,
  isLastSibling,
  isSaving,
}: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { page, depth, children } = node
  const hasChildren = children.length > 0
  const isExpanded = expanded.has(page.id)
  const saving = isSaving(page.id)
  const isCurrent = currentPageId === page.id

  const title = displayTitle(page, defaultLocale) || '(untitled)'
  const sortedLocales = [...page.translations.map((tr) => tr.locale)].sort((a, b) => {
    if (a === defaultLocale) return -1
    if (b === defaultLocale) return 1
    return a.localeCompare(b)
  })

  const isNested = depth > 0

  return (
    <li
      className={cn(
        'relative',
        !isNested && 'border-b border-border last:border-b-0',
      )}
    >
      <div
        className={cn(
          'flex items-center gap-2 py-2 pr-2 transition-colors',
          !isCurrent && 'pl-1',
          isCurrent
            ? 'border-l-2 border-l-indigo-500 bg-indigo-50 text-indigo-500'
            : 'text-muted-foreground hover:bg-background hover:text-foreground',
        )}
        style={isCurrent ? {
          // Extend the selected row's bg to the sidebar's full width, breaking
          // out of the nested <ul>'s ml-6 indent per depth level. Content stays
          // put thanks to the matching paddingLeft. The -2px in paddingLeft
          // compensates for the 2px left border so chevron stays aligned.
          marginLeft: `calc(${depth} * -1.5rem)`,
          paddingLeft: `calc(${depth} * 1.5rem + 0.25rem - 2px)`,
        } : undefined}
        aria-current={isCurrent ? 'page' : undefined}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggleExpand(page.id)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent"
            aria-label={
              isExpanded
                ? t('pages.tree.collapse', { defaultValue: 'Collapse' })
                : t('pages.tree.expand', { defaultValue: 'Expand' })
            }
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </button>
        ) : (
          <span className="h-6 w-6 shrink-0" aria-hidden />
        )}

        <button
          type="button"
          onClick={() => !isCurrent && navigate(`/pages/${page.id}`)}
          disabled={isCurrent}
          className={cn(
            'flex min-w-0 flex-1 flex-col items-start gap-1 text-left',
            isCurrent && 'cursor-default',
          )}
        >
          <p className="truncate text-sm font-medium">
            {title}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('audit.updatedAt', {
              when: formatRelative(page.updated_at, t),
              defaultValue: 'Updated {{when}}',
            })}
          </p>
          {/* Pills sit below the title. Offset by -ml-2 to compensate for the
              Badge's inner px-2, so pill text aligns with the title text. */}
          <div className="-ml-2 flex flex-wrap items-center gap-1">
            {page.status === 'archived' && (
              <Badge
                variant="outline"
                className="border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400"
              >
                {t('pages.status.archived', { defaultValue: 'Archived' })}
              </Badge>
            )}
            {sortedLocales.length === 0 ? (
              <span className="ml-2 text-xs text-muted-foreground">—</span>
            ) : (
              sortedLocales.map((loc) => {
                const trStatus = page.translations.find((tr) => tr.locale === loc)?.translation_status
                return (
                  <Badge
                    key={loc}
                    variant={loc === defaultLocale ? 'secondary' : 'outline'}
                    className="uppercase"
                    title={trStatus === 'stale'
                      ? t('pages.translationStatus.stale', { defaultValue: 'Stale (source has changed)' })
                      : undefined}
                  >
                    {loc}
                    {trStatus === 'stale' && (
                      <span aria-hidden className="ml-1 text-xs text-amber-500">⚠</span>
                    )}
                  </Badge>
                )
              })
            )}
          </div>
        </button>

        <Switch
          checked={page.status === 'active'}
          onCheckedChange={() => onToggleActive(page)}
          disabled={!canEdit || saving}
          aria-label={t('pages.fields.active', { defaultValue: 'Active' })}
        />

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label={t('pages.tree.actions', { defaultValue: 'Actions' })}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" sideOffset={6} className="w-44">
            {canViewActivity && (
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => onShowActivity(page)}>
                  <Activity />
                  {t('audit.viewActivity', { defaultValue: 'View activity' })}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            )}
            {canEdit && (
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => navigate(`/pages/${page.id}?edit=1`)}>
                  <Pencil />
                  {t('pages.editPage', { defaultValue: 'Edit page' })}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onAddChild(page)}>
                  <Plus />
                  {t('pages.tree.addChild', { defaultValue: 'Add child page' })}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onMoveUp(page)}
                  disabled={isFirstSibling || saving}
                >
                  <ArrowUp />
                  {t('pages.editor.moveUp', { defaultValue: 'Move up' })}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onMoveDown(page)}
                  disabled={isLastSibling || saving}
                >
                  <ArrowDown />
                  {t('pages.editor.moveDown', { defaultValue: 'Move down' })}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            )}
            {canDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem variant="destructive" onClick={() => onDelete(page)}>
                    <Trash2 />
                    {t('pages.editor.delete', { defaultValue: 'Delete' })}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

      </div>

      {hasChildren && isExpanded && (
        <ul className="ml-6">
          {children.map((child, idx) => (
            <PageTreeRow
              key={child.page.id}
              node={child}
              expanded={expanded}
              currentPageId={currentPageId}
              defaultLocale={defaultLocale}
              onToggleExpand={onToggleExpand}
              onToggleActive={onToggleActive}
              onMoveUp={onMoveUp}
              onMoveDown={onMoveDown}
              onDelete={onDelete}
              onAddChild={onAddChild}
              onShowActivity={onShowActivity}
              canEdit={canEdit}
              canDelete={canDelete}
              canViewActivity={canViewActivity}
              isFirstSibling={idx === 0}
              isLastSibling={idx === children.length - 1}
              isSaving={isSaving}
            />
          ))}
        </ul>
      )}

    </li>
  )
}
