import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { createInvite, type Invite, type Role } from '@/lib/team'
import type { Workspace } from '@/lib/workspaces'

interface Props {
  open: boolean
  onClose: () => void
  /** Workspaces the caller can invite to (already filtered by their admin scope on the server). */
  availableWorkspaces: Workspace[]
  /** Pre-selected workspace ID (when invite is opened from the Workspace tab). */
  presetWorkspaceId?: string
  /** Whether to show the "Invite as tenant owner" checkbox (caller is owner/staff). */
  canPromote: boolean
  onCreated: (invite: Invite) => void
}

interface MembershipState {
  workspace_id: string
  workspace_name: string
  selected: boolean
  role: Role
}

export function InviteMemberModal(props: Props) {
  const { open, onClose, availableWorkspaces, presetWorkspaceId, canPromote, onCreated } = props
  const { t } = useTranslation()
  const [email, setEmail] = useState('')
  const [isOwner, setIsOwner] = useState(false)
  const [memberships, setMemberships] = useState<MembershipState[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setEmail('')
    setIsOwner(false)
    setError(null)
    setMemberships(
      availableWorkspaces.map((w) => ({
        workspace_id: w.id,
        workspace_name: w.name,
        selected: presetWorkspaceId === w.id,
        role: 'viewer' as Role,
      })),
    )
  }, [open, availableWorkspaces, presetWorkspaceId])

  const toggle = (idx: number) => {
    setMemberships((prev) => prev.map((m, i) => i === idx ? { ...m, selected: !m.selected } : m))
  }
  const setRole = (idx: number, role: Role) => {
    setMemberships((prev) => prev.map((m, i) => i === idx ? { ...m, role } : m))
  }

  const handleSubmit = async () => {
    setSubmitting(true)
    setError(null)
    const selected = memberships.filter((m) => m.selected)
    try {
      const invite = await createInvite({
        email: email.trim(),
        is_tenant_owner: isOwner,
        memberships: selected.map(({ workspace_id, role }) => ({ workspace_id, role })),
      })
      toast.success(t('team.invites.createdToast', { email: invite.email, defaultValue: 'Invite sent to {{email}}' }))
      onCreated(invite)
      onClose()
    } catch (err: unknown) {
      const apiError = err as { email?: string; detail?: string; memberships?: string }
      setError(apiError.email ?? apiError.memberships ?? apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit = email.trim() && (isOwner || memberships.some((m) => m.selected))

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('team.invites.modalTitle', { defaultValue: 'Invite member' })}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div>
            <Label htmlFor="invite-email">{t('team.invites.emailLabel', { defaultValue: 'Email' })}</Label>
            <Input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="someone@example.com"
              autoFocus
            />
          </div>
          {canPromote && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="invite-owner"
                checked={isOwner}
                onCheckedChange={(v) => setIsOwner(v === true)}
              />
              <Label htmlFor="invite-owner" className="text-sm font-normal">
                {t('team.invites.ownerLabel', { defaultValue: 'Invite as tenant owner (cross-workspace authority)' })}
              </Label>
            </div>
          )}
          <div>
            <Label>{t('team.invites.workspacesLabel', { defaultValue: 'Workspaces & roles' })}</Label>
            <div className="mt-2 flex max-h-60 flex-col gap-2 overflow-auto rounded-md border border-border p-2">
              {memberships.length === 0 ? (
                <p className="p-2 text-sm text-muted-foreground">
                  {t('team.invites.noWorkspacesAvailable', { defaultValue: 'No workspaces available for invites.' })}
                </p>
              ) : (
                memberships.map((m, idx) => (
                  <div key={m.workspace_id} className="flex items-center justify-between gap-2 rounded p-1">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={`ws-${m.workspace_id}`}
                        checked={m.selected}
                        onCheckedChange={() => toggle(idx)}
                      />
                      <Label htmlFor={`ws-${m.workspace_id}`} className="text-sm font-normal">
                        {m.workspace_name}
                      </Label>
                    </div>
                    <Select value={m.role} onValueChange={(v) => v && setRole(idx, v as Role)} disabled={!m.selected}>
                      <SelectTrigger className="h-7 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="viewer">viewer</SelectItem>
                        <SelectItem value="editor">editor</SelectItem>
                        <SelectItem value="admin">admin</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ))
              )}
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting || !canSubmit}>
            {submitting
              ? t('team.invites.submitting', { defaultValue: 'Sending…' })
              : t('team.invites.submit', { defaultValue: 'Send invite' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
