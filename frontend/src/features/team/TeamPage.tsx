import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Plus, Users } from 'lucide-react'
import { Button } from '@/shared/ui/button'
import { Card } from '@/shared/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/shared/ui/alert-dialog'
import { isStepUpCancelled, useStepUp } from '@/shared/hooks/useStepUp'
import { localizedErrorOr, type ApiError } from '@/shared/api/client'
import { memberLabel } from '@/shared/lib/user'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveWorkspace, useWorkspaceStore } from '@/shared/stores/workspace'
import {
  canViewWorkspaceTeam, canViewPlatformTeam, canPromoteToOwner,
} from '@/shared/lib/permissions'
import {
  listMembers, listInvites, removeMember, resendInvite, revokeInvite,
  type Invite, type Member,
} from '@/shared/api/team'
import { MembersList } from './components/MembersList'
import { PendingInvitesList } from './components/PendingInvitesList'
import { InviteMemberModal } from './components/InviteMemberModal'
import { EditMemberModal } from './components/EditMemberModal'

type TabValue = 'workspace' | 'platform'

export function TeamPage() {
  const { t } = useTranslation()
  const { requestStepUp, stepUpDialog } = useStepUp()
  const user = useAuthStore((s) => s.user)
  const workspace = useActiveWorkspace()
  const allWorkspaces = useWorkspaceStore((s) => s.workspaces)

  const showWorkspaceTab = canViewWorkspaceTeam(user, workspace?.tenant)
  const showPlatformTab = canViewPlatformTeam(user)

  const [tab, setTab] = useState<TabValue>(showWorkspaceTab ? 'workspace' : 'platform')

  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [loading, setLoading] = useState(true)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [editing, setEditing] = useState<Member | null>(null)
  const [pendingRemove, setPendingRemove] = useState<{ member: Member; scope: 'workspace' | 'tenant' } | null>(null)

  // Sequence-token race guard: every refresh increments the counter and
  // only commits its result if it's still the latest. The same counter
  // is shared between the tab-driven effect AND the manual `refresh()`
  // calls (post-action reloads), so a fast tab flip immediately after
  // a successful invite/remove can't be clobbered by the older request.
  const requestSeq = useRef(0)

  const refresh = useCallback(async () => {
    if (!workspace) return
    const myId = ++requestSeq.current
    const scope = tab === 'workspace' ? { workspace: workspace.id } : undefined
    try {
      const [m, i] = await Promise.all([listMembers(scope), listInvites(scope)])
      if (myId !== requestSeq.current) return
      setMembers(m)
      setInvites(i)
    } catch {
      if (myId !== requestSeq.current) return
      setMembers([])
      setInvites([])
    } finally {
      if (myId === requestSeq.current) setLoading(false)
    }
  }, [tab, workspace])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!showWorkspaceTab && !showPlatformTab) {
    return (
      <div className="cmp-team-page p-6">
        <p className="text-sm text-muted-foreground">
          {t('team.notAuthorized', { defaultValue: 'You do not have permission to manage this team.' })}
        </p>
      </div>
    )
  }

  if (!workspace) return null

  // Workspaces the caller can invite to / edit memberships in.
  // Staff may have `tenant_id=null` (cross-tenant authority) — fall back
  // to the active workspace's tenant in that case so the UI doesn't
  // hide actions the backend allows. Tenant owners always have a
  // `tenant_id`, so the existing branch covers them.
  const scopeTenantId = user?.is_staff
    ? workspace?.tenant
    : user?.tenant_id
  const adminWorkspaceIds = new Set<string>(
    user?.is_staff || user?.is_tenant_owner
      ? allWorkspaces.flatMap((w) => w.tenant === scopeTenantId ? [w.id] : [])
      : (user?.role === 'admin' && workspace ? [workspace.id] : []),
  )
  const inviteAvailable = allWorkspaces.filter((w) => adminWorkspaceIds.has(w.id))

  const handleRemoveConfirmed = async () => {
    if (!pendingRemove) return
    try {
      const scope = pendingRemove.scope === 'workspace' ? { workspace: workspace.id } : undefined
      // Removing an owner from the tenant re-authenticates (see useStepUp).
      if (!scope && pendingRemove.member.is_tenant_owner) {
        await requestStepUp((current_password) => removeMember(pendingRemove.member.id, scope, current_password ?? ''))
      } else {
        await removeMember(pendingRemove.member.id, scope)
      }
      toast.success(t('team.removed', { defaultValue: 'Removed' }))
      setPendingRemove(null)
      void refresh()
    } catch (err: unknown) {
      if (isStepUpCancelled(err)) return
      const apiError = err as ApiError
      // Backend emits a stable `code` for the no-active-tenant 400 so
      // the SPA can localize without parsing the English detail.
      if (apiError.code === 'no_active_tenant') {
        toast.error(t('team.errors.noActiveTenant', {
          defaultValue: 'No active tenant; activate a workspace first.',
        }))
        return
      }
      toast.error(localizedErrorOr(err, t('common.saveError')))
    }
  }

  const handleResend = async (inv: Invite) => {
    try {
      if (inv.is_tenant_owner) {
        await requestStepUp((current_password) => resendInvite(inv.id, current_password ?? ''))
      } else {
        await resendInvite(inv.id)
      }
      toast.success(t('team.invites.resentToast', { defaultValue: 'Invite re-sent' }))
      void refresh()
    } catch (err: unknown) {
      if (isStepUpCancelled(err)) return
      const apiError = err as ApiError
      if (apiError.code === 'owner_invite_admin_forbidden') {
        toast.error(t('team.invites.ownerResendForbidden', {
          defaultValue: 'Only tenant owners or superusers can refresh owner invites.',
        }))
        return
      }
      toast.error(localizedErrorOr(err, t('common.saveError')))
    }
  }

  const handleRevoke = async (inv: Invite) => {
    try {
      await revokeInvite(inv.id)
      toast.success(t('team.invites.revokedToast', { defaultValue: 'Invite revoked' }))
      void refresh()
    } catch (err: unknown) {
      toast.error(localizedErrorOr(err, t('common.saveError')))
    }
  }

  const onlyOneTab = (showWorkspaceTab !== showPlatformTab)

  const tabContentProps = {
    loading,
    members,
    invites,
    workspaceId: workspace.id,
    userId: user?.id,
    adminWorkspaceIds,
    canPromote: canPromoteToOwner(user),
    isSuperuser: Boolean(user?.is_superuser),
    canSeePlatform: canViewPlatformTeam(user),
    onInviteOpen: () => setInviteOpen(true),
    onEdit: setEditing,
    onRemove: (member: Member, scope: 'workspace' | 'platform') =>
      setPendingRemove({ member, scope: scope === 'workspace' ? 'workspace' : 'tenant' }),
    onResend: handleResend,
    onRevoke: handleRevoke,
  }

  return (
    <div className="cmp-team-page">
      <div className="flex flex-col gap-6 p-6 lg:p-8">
        <div className="flex items-center gap-3">
          <Users className="h-6 w-6 text-muted-foreground" />
          <h1 className="text-2xl font-semibold text-foreground">
            {t('team.title', { defaultValue: 'Team' })}
          </h1>
        </div>

        {onlyOneTab ? (
          <TeamTabContent scope={showWorkspaceTab ? 'workspace' : 'platform'} {...tabContentProps} />
        ) : (
          <Tabs value={tab} onValueChange={(v) => v && setTab(v as TabValue)}>
            <TabsList variant="line" className="border-b border-border">
              <TabsTrigger value="workspace">
                {t('team.tabs.workspace', { name: workspace.name, defaultValue: 'Workspace · {{name}}' })}
              </TabsTrigger>
              <TabsTrigger value="platform">
                {t('team.tabs.platform', { defaultValue: 'Platform' })}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="workspace" className="mt-6">
              <TeamTabContent scope="workspace" {...tabContentProps} />
            </TabsContent>
            <TabsContent value="platform" className="mt-6">
              <TeamTabContent scope="platform" {...tabContentProps} />
            </TabsContent>
          </Tabs>
        )}
      </div>

      <InviteMemberModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        availableWorkspaces={inviteAvailable}
        presetWorkspaceId={tab === 'workspace' ? workspace.id : undefined}
        canPromote={canPromoteToOwner(user)}
        onCreated={() => void refresh()}
      />

      <EditMemberModal
        open={editing !== null}
        onClose={() => setEditing(null)}
        member={editing}
        allWorkspaces={allWorkspaces.filter((w) => w.tenant === workspace.tenant)}
        adminWorkspaceIds={adminWorkspaceIds}
        canPromote={canPromoteToOwner(user)}
        onSaved={() => void refresh()}
      />

      <AlertDialog open={pendingRemove !== null} onOpenChange={(v) => !v && setPendingRemove(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingRemove?.scope === 'workspace'
                ? t('team.confirmRemoveWorkspace.title', { defaultValue: 'Remove from this workspace?' })
                : t('team.confirmRemoveTenant.title', { defaultValue: 'Remove from tenant?' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingRemove?.scope === 'workspace'
                ? t('team.confirmRemoveWorkspace.body', {
                    name: memberLabel(pendingRemove?.member),
                    workspace: workspace.name,
                    defaultValue: '{{name}} will lose access to "{{workspace}}". Other workspaces are unaffected.',
                  })
                : t('team.confirmRemoveTenant.body', {
                    name: memberLabel(pendingRemove?.member),
                    defaultValue: '{{name}} will lose access to ALL workspaces in this tenant. This is irreversible from this UI.',
                  })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel', { defaultValue: 'Cancel' })}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemoveConfirmed}>
              {t('team.removeAction', { defaultValue: 'Remove' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {stepUpDialog}
    </div>
  )
}

interface TeamTabContentProps {
  scope: 'workspace' | 'platform'
  loading: boolean
  members: Member[]
  invites: Invite[]
  workspaceId: string
  userId: string | undefined
  adminWorkspaceIds: Set<string>
  canPromote: boolean
  /** Superusers alone may edit/remove protected (platform staff) members. */
  isSuperuser: boolean
  canSeePlatform: boolean
  onInviteOpen: () => void
  onEdit: (m: Member) => void
  onRemove: (m: Member, scope: 'workspace' | 'platform') => void
  onResend: (inv: Invite) => Promise<void>
  onRevoke: (inv: Invite) => Promise<void>
}

function TeamTabContent({
  scope, loading, members, invites, workspaceId, userId, adminWorkspaceIds,
  canPromote, isSuperuser, canSeePlatform, onInviteOpen, onEdit, onRemove, onResend, onRevoke,
}: TeamTabContentProps) {
  const { t } = useTranslation()
  return (
    <div className="cmp-team-tab-content flex flex-col gap-4">
      <div className="flex items-center justify-end">
        <Button onClick={onInviteOpen}>
          <Plus className="mr-1 h-4 w-4" />
          {t('team.inviteAction', { defaultValue: 'Invite member' })}
        </Button>
      </div>
      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-foreground">
          {t('team.membersTitle', { defaultValue: 'Members' })}
        </h3>
        {loading ? (
          <p className="text-sm text-muted-foreground">{t('common.loading', { defaultValue: 'Loading…' })}</p>
        ) : (
          <MembersList
            members={members}
            scopedWorkspaceId={scope === 'workspace' ? workspaceId : undefined}
            // Per-row predicates that mirror the backend rule, so we
            // never render Edit/Remove for rows the server will 403.
            canEdit={(m) => {
              if (m.id === userId) return false
              if (m.is_protected && !isSuperuser) return false
              if (m.is_tenant_owner && !canPromote) return false
              if (scope === 'platform') return canSeePlatform
              // Workspace tab: caller must admin THIS workspace, AND target
              // must have a membership we'd touch (or be a tenant owner the
              // caller can demote).
              return adminWorkspaceIds.has(workspaceId)
                && (m.memberships.some((x) => adminWorkspaceIds.has(x.workspace_id))
                    || (m.is_tenant_owner && canPromote))
            }}
            canRemove={(m) => {
              if (m.id === userId) return false
              if (m.is_protected && !isSuperuser) return false
              if (m.is_tenant_owner && !canPromote) return false
              if (scope === 'platform') return canSeePlatform
              // Workspace tab: removal drops THIS workspace's membership.
              return adminWorkspaceIds.has(workspaceId)
                && m.memberships.some((x) => x.workspace_id === workspaceId)
            }}
            onEdit={onEdit}
            onRemove={(member) => onRemove(member, scope)}
          />
        )}
      </Card>
      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-foreground">
          {t('team.invites.title', { defaultValue: 'Pending invites' })}
        </h3>
        <PendingInvitesList invites={invites} canPromote={canPromote} onResend={onResend} onRevoke={onRevoke} />
      </Card>
    </div>
  )
}
