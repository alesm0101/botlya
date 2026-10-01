import { useTranslation } from 'react-i18next'
import { MoreHorizontal, RefreshCw, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Invite } from '@/lib/team'

interface Props {
  invites: Invite[]
  /** Owner invites can only be refreshed by owners/superusers. */
  canPromote: boolean
  onResend: (invite: Invite) => void
  onRevoke: (invite: Invite) => void
}

function relativeExpires(iso: string, t: ReturnType<typeof useTranslation>['t']): string {
  const ms = new Date(iso).getTime() - Date.now()
  if (ms < 0) return t('team.invites.expired', { defaultValue: 'expired' })
  const days = Math.floor(ms / (1000 * 60 * 60 * 24))
  if (days >= 1) return t('team.invites.expiresInDays', { count: days, defaultValue: 'expires in {{count}}d' })
  const hours = Math.floor(ms / (1000 * 60 * 60))
  return t('team.invites.expiresInHours', { count: Math.max(1, hours), defaultValue: 'expires in {{count}}h' })
}

export function PendingInvitesList({ invites, canPromote, onResend, onRevoke }: Props) {
  const { t } = useTranslation()
  if (invites.length === 0) {
    return (
      <p className="cmp-pending-invites-list rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
        {t('team.invites.empty', { defaultValue: 'No pending invites.' })}
      </p>
    )
  }
  return (
    <ul className="cmp-pending-invites-list flex flex-col gap-2">
      {invites.map((inv) => (
        <li
          key={inv.id}
          className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900 dark:bg-amber-950/20"
        >
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-sm font-medium text-foreground">{inv.email}</p>
            <p className="truncate text-xs text-muted-foreground">
              {inv.workspace_roles.map((r) => `${r.workspace_name} · ${r.role}`).join(', ') || t('team.invites.ownerOnly', { defaultValue: 'tenant owner' })}
              {' · '}
              {relativeExpires(inv.expires_at, t)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {t('team.invites.pendingBadge', { defaultValue: 'pending' })}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t('team.actionsFor', { name: inv.email, defaultValue: 'Actions for {{name}}' })}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <MoreHorizontal className="h-4 w-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(!inv.is_tenant_owner || canPromote) && (
                  <DropdownMenuItem onClick={() => onResend(inv)}>
                    <RefreshCw className="h-4 w-4" /> {t('team.invites.resend', { defaultValue: 'Resend' })}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem variant="destructive" onClick={() => onRevoke(inv)}>
                  <Trash2 className="h-4 w-4" /> {t('team.invites.revoke', { defaultValue: 'Revoke' })}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </li>
      ))}
    </ul>
  )
}
