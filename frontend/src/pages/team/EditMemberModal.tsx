import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { updateMember, type Member, type Role } from '@/lib/team'
import type { Workspace } from '@/lib/workspaces'

interface Props {
  open: boolean
  onClose: () => void
  member: Member | null
  /** All workspaces visible to the caller. */
  allWorkspaces: Workspace[]
  /** Subset of workspace IDs the caller can administer (others render read-only). */
  adminWorkspaceIds: Set<string>
  canPromote: boolean
  onSaved: (member: Member) => void
}

interface RowState {
  workspace_id: string
  workspace_name: string
  selected: boolean
  role: Role
  editable: boolean
}

export function EditMemberModal({ open, onClose, member, allWorkspaces, adminWorkspaceIds, canPromote, onSaved }: Props) {
  const { t } = useTranslation()
  const [isOwner, setIsOwner] = useState(false)
  const [rows, setRows] = useState<RowState[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !member) return
    setIsOwner(member.is_tenant_owner)
    setError(null)
    const byId = new Map(member.memberships.map((m) => [m.workspace_id, m]))
    setRows(
      allWorkspaces.map((w) => {
        const cur = byId.get(w.id)
        return {
          workspace_id: w.id,
          workspace_name: w.name,
          selected: Boolean(cur),
          role: (cur?.role ?? 'viewer') as Role,
          editable: adminWorkspaceIds.has(w.id),
        }
      }),
    )
  }, [open, member, allWorkspaces, adminWorkspaceIds])

  const toggle = (idx: number) => {
    setRows((prev) => prev.map((r, i) => i === idx && r.editable ? { ...r, selected: !r.selected } : r))
  }
  const setRole = (idx: number, role: Role) => {
    setRows((prev) => prev.map((r, i) => i === idx ? { ...r, role } : r))
  }

  const handleSubmit = async () => {
    if (!member) return
    setSubmitting(true)
    setError(null)
    try {
      const memberships = rows
        .filter((r) => r.editable && r.selected)
        .map(({ workspace_id, role }) => ({ workspace_id, role }))
      const payload: { is_tenant_owner?: boolean; memberships: typeof memberships } = { memberships }
      if (canPromote && member.is_tenant_owner !== isOwner) {
        payload.is_tenant_owner = isOwner
      }
      const updated = await updateMember(member.id, payload)
      toast.success(t('team.editor.savedToast', { defaultValue: 'Saved' }))
      onSaved(updated)
      onClose()
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      setError(apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSubmitting(false)
    }
  }

  if (!member) return null
  const display = `${member.first_name} ${member.last_name}`.trim() || member.email

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('team.editor.modalTitle', { name: display, defaultValue: 'Edit {{name}}' })}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {canPromote && (
            <div className="flex items-center gap-2">
              <Checkbox id="edit-owner" checked={isOwner} onCheckedChange={(v) => setIsOwner(v === true)} />
              <Label htmlFor="edit-owner" className="text-sm font-normal">
                {t('team.editor.ownerLabel', { defaultValue: 'Tenant owner (cross-workspace authority)' })}
              </Label>
            </div>
          )}
          <div>
            <Label>{t('team.editor.workspacesLabel', { defaultValue: 'Workspaces & roles' })}</Label>
            <div className="mt-2 flex max-h-60 flex-col gap-2 overflow-auto rounded-md border border-border p-2">
              {rows.map((r, idx) => (
                <div
                  key={r.workspace_id}
                  className={`flex items-center justify-between gap-2 rounded p-1 ${!r.editable ? 'opacity-50' : ''}`}
                  title={!r.editable ? t('team.editor.readOnlyTooltip', { defaultValue: 'You are not an admin of this workspace.' }) : undefined}
                >
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`edit-ws-${r.workspace_id}`}
                      checked={r.selected}
                      disabled={!r.editable}
                      onCheckedChange={() => toggle(idx)}
                    />
                    <Label htmlFor={`edit-ws-${r.workspace_id}`} className="text-sm font-normal">
                      {r.workspace_name}
                    </Label>
                  </div>
                  <Select
                    value={r.role}
                    onValueChange={(v) => v && setRole(idx, v as Role)}
                    disabled={!r.editable || !r.selected}
                  >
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
              ))}
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            {t('common.cancel', { defaultValue: 'Cancel' })}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting
              ? t('common.saving', { defaultValue: 'Saving…' })
              : t('common.save', { defaultValue: 'Save' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
