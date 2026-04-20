import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import type { Page } from '@/lib/pages'
import type { PageTreeNode } from '@/lib/page-tree'
import { cn } from '@/lib/utils'

interface Props {
  node: PageTreeNode
  expanded: Set<number>
  /** Id of the page currently open in the editor (from URL); used to highlight it. */
  currentPageId: number | null
  onToggleExpand: (id: number) => void
  onToggleActive: (page: Page) => void
  onMoveUp: (page: Page) => void
  onMoveDown: (page: Page) => void
  onDelete: (page: Page) => void
  canEdit: boolean
  canDelete: boolean
  isFirstSibling: boolean
  isLastSibling: boolean
  /** Returns true if the given page id is currently being saved. */
  isSaving: (id: number) => boolean
}

export function PageTreeRow({
  node,
  expanded,
  currentPageId,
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
          aria-label={isExpanded ? t('pages.tree.collapse') : t('pages.tree.expand')}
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
              {page.title}
            </p>
            <p className="truncate text-xs text-muted-foreground">/{page.slug}</p>
          </div>
        </button>

        <Tooltip>
          <TooltipTrigger
            render={
              <Switch
                checked={page.status === 'active'}
                onCheckedChange={() => setPendingToggle(true)}
                disabled={!canEdit || saving}
                aria-label={t('pages.fields.active')}
              />
            }
          />
          <TooltipContent side="top">
            {page.status === 'active'
              ? t('pages.tree.toggleTooltipActive')
              : t('pages.tree.toggleTooltipInactive')}
          </TooltipContent>
        </Tooltip>

        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => navigate(`/pages/${page.id}?modal=edit-page-metadata`)}
          aria-label={t('pages.tree.edit')}
        >
          <Pencil className="h-4 w-4 text-muted-foreground" />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label={t('pages.tree.actions')}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" sideOffset={6} className="w-44">
            {canEdit && (
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => navigate(`/pages/new?parent=${page.id}`)}>
                  <Plus />
                  {t('pages.tree.addChild')}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            )}
            {canEdit && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onClick={() => onMoveUp(page)}
                    disabled={isFirstSibling || saving}
                  >
                    <ArrowUp />
                    {t('pages.editor.moveUp')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onMoveDown(page)}
                    disabled={isLastSibling || saving}
                  >
                    <ArrowDown />
                    {t('pages.editor.moveDown')}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </>
            )}
            {canDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem variant="destructive" onClick={() => onDelete(page)}>
                    <Trash2 />
                    {t('pages.editor.delete')}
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
                ? t('pages.tree.confirmDeactivateTitle')
                : t('pages.tree.confirmActivateTitle')}
            </DialogTitle>
            <DialogDescription>
              {page.status === 'active'
                ? t('pages.tree.confirmDeactivateDescription', { title: page.title })
                : t('pages.tree.confirmActivateDescription', { title: page.title })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingToggle(false)}>
              {t('pages.editor.cancel')}
            </Button>
            <Button onClick={handleConfirmToggle}>{t('pages.editor.confirm')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  )
}
