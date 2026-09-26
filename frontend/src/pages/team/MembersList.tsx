import { useTranslation } from 'react-i18next'
import { Crown, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { userInitials } from '@/lib/user'
import type { Member } from '@/lib/team'

interface Props {
  members: Member[]
  /** When set, the list is workspace-scoped — only that workspace's role is shown
   *  per row, and the Remove action is "remove from this workspace". */
  scopedWorkspaceId?: string
  canEdit: (member: Member) => boolean
  canRemove: (member: Member) => boolean
  onEdit: (member: Member) => void
  onRemove: (member: Member) => void
}

const RANK = { admin: 3, editor: 2, viewer: 1 } as const

function pickRolePill(member: Member, scopedWorkspaceId?: string): { label: string; tone: string } | null {
  if (member.is_tenant_owner) {
    return { label: 'owner', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' }
  }
  if (scopedWorkspaceId) {
    const m = member.memberships.find((x) => x.workspace_id === scopedWorkspaceId)
    return m ? { label: m.role, tone: roleTone(m.role) } : null
  }
  // Platform scope: pick highest-rank role.
  let best: { label: string; tone: string } | null = null
  let bestRank = 0
  for (const m of member.memberships) {
    const r = RANK[m.role as keyof typeof RANK]
    if (r > bestRank) { bestRank = r; best = { label: m.role, tone: roleTone(m.role) } }
  }
  return best
}

function roleTone(role: string): string {
  if (role === 'admin') return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300'
  if (role === 'editor') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
  return 'bg-muted text-muted-foreground'
}

export function MembersList(props: Props) {
  const { members, scopedWorkspaceId, canEdit, canRemove, onEdit, onRemove } = props
  const { t } = useTranslation()

  if (members.length === 0) {
    return (
      <p className="cmp-members-list rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        {t('team.empty', { defaultValue: 'No members yet.' })}
      </p>
    )
  }

  return (
    <ul className="cmp-members-list flex flex-col gap-2">
      {members.map((m) => {
        const pill = pickRolePill(m, scopedWorkspaceId)
        const display = `${m.first_name} ${m.last_name}`.trim() || m.email
        return (
          <li
            key={m.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <Avatar className="h-9 w-9">
                <AvatarFallback className="bg-indigo-500 text-sm font-semibold uppercase text-white">
                  {userInitials({
                    first_name: m.first_name,
                    last_name: m.last_name,
                    username: '',
                    email: m.email,
                  })}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-medium text-foreground">{display}</p>
                  {m.is_tenant_owner && (
                    <Crown className="h-3.5 w-3.5 text-amber-500" aria-label={t('team.tenantOwnerLabel', { defaultValue: 'Tenant owner' })} />
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {pill && (
                <Badge variant="secondary" className={`capitalize ${pill.tone}`}>
                  {pill.label}
                </Badge>
              )}
              {!scopedWorkspaceId && m.memberships.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  {m.memberships.map((x) => x.workspace_name).join(', ')}
                </span>
              )}
              {(canEdit(m) || canRemove(m)) && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={t('team.actionsLabel', { defaultValue: 'Actions' })}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {canEdit(m) && (
                      <DropdownMenuItem onClick={() => onEdit(m)}>
                        <Pencil className="h-4 w-4" /> {t('team.editAction', { defaultValue: 'Edit' })}
                      </DropdownMenuItem>
                    )}
                    {canRemove(m) && (
                      <DropdownMenuItem variant="destructive" onClick={() => onRemove(m)}>
                        <Trash2 className="h-4 w-4" /> {t('team.removeAction', { defaultValue: 'Remove' })}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
