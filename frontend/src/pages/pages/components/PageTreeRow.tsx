import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
  canEdit: boolean
  canDelete: boolean
  isFirstSibling: boolean
  isLastSibling: boolean
  isSaving: (id: string) => boolean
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
  canEdit,
  canDelete,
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
  const [pendingToggle, setPendingToggle] = useState(false)

  const title = displayTitle(page, defaultLocale) || '(untitled)'
  const sortedLocales = [...page.translations.map((tr) => tr.locale)].sort((a, b) => {
    if (a === defaultLocale) return -1
    if (b === defaultLocale) return 1
    return a.localeCompare(b)
  })

  const handleConfirmToggle = () => {
    setPendingToggle(false)
    onToggleActive(page)
  }

  return (
    <li className="border-b border-border last:border-b-0">
      <div
        className={cn(
          'flex items-center gap-2 py-2.5 pr-3',
          isCurrent
            ? 'bg-accent/60 border-l-2 border-l-indigo-500'
            : 'hover:bg-background',
        )}
        style={{ paddingLeft: `${depth * 20 + 12}px` }}
        aria-current={isCurrent ? 'page' : undefined}
      >
        <button
          type="button"
          onClick={() => hasChildren && onToggleExpand(page.id)}
          className={cn(
            'flex h-6 w-6 items-center justify-center rounded text-muted-foreground',
            !hasChildren && 'invisible',
          )}
          aria-label={isExpanded ? t('pages.tree.collapse', { defaultValue: 'Collapse' }) : t('pages.tree.expand', { defaultValue: 'Expand' })}
        >
          {isExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => !isCurrent && navigate(`/pages/${page.id}`)}
          disabled={isCurrent}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-3 text-left',
            isCurrent && 'cursor-default',
          )}
        >
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                'truncate text-sm font-medium',
                isCurrent ? 'text-indigo-600' : 'text-foreground',
              )}
            >
              {title}
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              {sortedLocales.length === 0 ? (
                <span className="text-xs text-muted-foreground">—</span>
              ) : (
                sortedLocales.map((loc) => (
                  <Badge
                    key={loc}
                    variant={loc === defaultLocale ? 'secondary' : 'outline'}
                    className="uppercase"
                  >
                    {loc}
                  </Badge>
                ))
              )}
            </div>
          </div>
        </button>

        <Switch
          checked={page.status === 'active'}
          onCheckedChange={() => setPendingToggle(true)}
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
            {canEdit && (
              <DropdownMenuGroup>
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
        <ul>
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
              canEdit={canEdit}
              canDelete={canDelete}
              isFirstSibling={idx === 0}
              isLastSibling={idx === children.length - 1}
              isSaving={isSaving}
            />
          ))}
        </ul>
      )}

      <Dialog open={pendingToggle} onOpenChange={setPendingToggle}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {page.status === 'active'
                ? t('pages.tree.confirmDeactivateTitle', { defaultValue: 'Deactivate page?' })
                : t('pages.tree.confirmActivateTitle', { defaultValue: 'Activate page?' })}
            </DialogTitle>
            <DialogDescription>
              {page.status === 'active'
                ? t('pages.tree.confirmDeactivateDescription', { title, defaultValue: 'Deactivate "{{title}}"?' })
                : t('pages.tree.confirmActivateDescription', { title, defaultValue: 'Activate "{{title}}"?' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingToggle(false)}>
              {t('pages.editor.cancel', { defaultValue: 'Cancel' })}
            </Button>
            <Button onClick={handleConfirmToggle}>{t('pages.editor.confirm', { defaultValue: 'Confirm' })}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  )
}
