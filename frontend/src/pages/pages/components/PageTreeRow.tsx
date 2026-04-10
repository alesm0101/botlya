import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, MoreHorizontal, Plus, Trash2 } from 'lucide-react'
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
import { cn } from '@/lib/utils'

interface Props {
  node: PageTreeNode
  expanded: Set<number>
  onToggleExpand: (id: number) => void
  onToggleActive: (page: Page) => void
  onMoveUp: (page: Page) => void
  onMoveDown: (page: Page) => void
  onDelete: (page: Page) => void
  canEdit: boolean
  canDelete: boolean
  isFirstSibling: boolean
  isLastSibling: boolean
  saving: boolean
}

export function PageTreeRow({
  node,
  expanded,
  onToggleExpand,
  onToggleActive,
  onMoveUp,
  onMoveDown,
  onDelete,
  canEdit,
  canDelete,
  isFirstSibling,
  isLastSibling,
  saving,
}: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { page, depth, children } = node
  const hasChildren = children.length > 0
  const isExpanded = expanded.has(page.id)

  return (
    <li className="border-b border-slate-100 last:border-b-0">
      <div
        className="flex items-center gap-2 py-2.5 pr-3 hover:bg-slate-50"
        style={{ paddingLeft: `${depth * 20 + 12}px` }}
      >
        <button
          type="button"
          onClick={() => hasChildren && onToggleExpand(page.id)}
          className={cn(
            'flex h-6 w-6 items-center justify-center rounded text-slate-400',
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
          onClick={() => navigate(`/pages/${page.id}`)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900">{page.title}</p>
            <p className="truncate text-xs text-slate-400">/{page.slug}</p>
          </div>
        </button>

        <Switch
          checked={page.active}
          onCheckedChange={() => onToggleActive(page)}
          disabled={!canEdit || saving}
          aria-label={t('pages.fields.active')}
        />

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label={t('pages.tree.actions')}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" sideOffset={6} className="w-44">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => navigate(`/pages/${page.id}`)}>
                {t('pages.tree.edit')}
              </DropdownMenuItem>
              {canEdit && (
                <DropdownMenuItem onClick={() => navigate(`/pages/new?parent=${page.id}`)}>
                  <Plus />
                  {t('pages.tree.addChild')}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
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
              onToggleExpand={onToggleExpand}
              onToggleActive={onToggleActive}
              onMoveUp={onMoveUp}
              onMoveDown={onMoveDown}
              onDelete={onDelete}
              canEdit={canEdit}
              canDelete={canDelete}
              isFirstSibling={idx === 0}
              isLastSibling={idx === children.length - 1}
              saving={saving}
            />
          ))}
        </ul>
      )}
    </li>
  )
}
