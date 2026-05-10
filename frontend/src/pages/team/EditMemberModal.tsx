import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useFieldArray, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Form, FormControl, FormField, FormItem,
} from '@/components/ui/form'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { updateMember, type Member } from '@/lib/team'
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

export function EditMemberModal(props: Props) {
  const { open, onClose, member, allWorkspaces, adminWorkspaceIds, canPromote, onSaved } = props
  const { t } = useTranslation()

  const schema = useMemo(
    () => z.object({
      is_tenant_owner: z.boolean(),
      memberships: z.array(z.object({
        workspace_id: z.string(),
        workspace_name: z.string(),
        selected: z.boolean(),
        role: z.enum(['admin', 'editor', 'viewer']),
        editable: z.boolean(),
      })),
    }),
    [],
  )
  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { is_tenant_owner: false, memberships: [] },
  })
  const { fields } = useFieldArray({ control: form.control, name: 'memberships' })

  useEffect(() => {
    if (!open || !member) return
    const byId = new Map(member.memberships.map((m) => [m.workspace_id, m]))
    form.reset({
      is_tenant_owner: member.is_tenant_owner,
      memberships: allWorkspaces.map((w) => {
        const cur = byId.get(w.id)
        return {
          workspace_id: w.id,
          workspace_name: w.name,
          selected: Boolean(cur),
          role: (cur?.role ?? 'viewer') as 'admin' | 'editor' | 'viewer',
          editable: adminWorkspaceIds.has(w.id),
        }
      }),
    })
  }, [open, member, allWorkspaces, adminWorkspaceIds, form])

  const onSubmit = async (values: FormValues) => {
    if (!member) return
    try {
      const memberships = values.memberships
        .filter((r) => r.editable && r.selected)
        .map(({ workspace_id, role }) => ({ workspace_id, role }))
      const payload: { is_tenant_owner?: boolean; memberships: typeof memberships } = { memberships }
      if (canPromote && member.is_tenant_owner !== values.is_tenant_owner) {
        payload.is_tenant_owner = values.is_tenant_owner
      }
      const updated = await updateMember(member.id, payload)
      toast.success(t('team.editor.savedToast', { defaultValue: 'Saved' }))
      onSaved(updated)
      onClose()
    } catch (err: unknown) {
      const apiError = err as { detail?: string; memberships?: string; is_tenant_owner?: string }
      if (apiError.memberships) form.setError('memberships', { message: apiError.memberships })
      else if (apiError.is_tenant_owner) form.setError('is_tenant_owner', { message: apiError.is_tenant_owner })
      else form.setError('root', { message: apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }) })
    }
  }

  const submitting = form.formState.isSubmitting
  const rootError = form.formState.errors.root?.message

  if (!member) return null
  const display = `${member.first_name} ${member.last_name}`.trim() || member.email

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !submitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('team.editor.modalTitle', { name: display, defaultValue: 'Edit {{name}}' })}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            {canPromote && (
              <FormField
                control={form.control}
                name="is_tenant_owner"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center gap-2 space-y-0">
                    <FormControl>
                      <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} id="edit-owner" />
                    </FormControl>
                    <Label htmlFor="edit-owner" className="text-sm font-normal">
                      {t('team.editor.ownerLabel', { defaultValue: 'Tenant owner (cross-workspace authority)' })}
                    </Label>
                  </FormItem>
                )}
              />
            )}

            <div>
              <Label>{t('team.editor.workspacesLabel', { defaultValue: 'Workspaces & roles' })}</Label>
              <div className="mt-2 flex max-h-60 flex-col gap-2 overflow-auto rounded-md border border-border p-2">
                {fields.map((row, idx) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between gap-2 rounded p-1 ${!row.editable ? 'opacity-50' : ''}`}
                    title={!row.editable ? t('team.editor.readOnlyTooltip', { defaultValue: 'You are not an admin of this workspace.' }) : undefined}
                  >
                    <div className="flex items-center gap-2">
                      <FormField
                        control={form.control}
                        name={`memberships.${idx}.selected`}
                        render={({ field }) => (
                          <Checkbox
                            id={`edit-ws-${row.workspace_id}`}
                            checked={field.value}
                            disabled={!row.editable}
                            onCheckedChange={(v) => field.onChange(v === true)}
                          />
                        )}
                      />
                      <Label htmlFor={`edit-ws-${row.workspace_id}`} className="text-sm font-normal">
                        {row.workspace_name}
                      </Label>
                    </div>
                    <FormField
                      control={form.control}
                      name={`memberships.${idx}.role`}
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={(v) => v && field.onChange(v)}
                          disabled={!row.editable || !form.watch(`memberships.${idx}.selected`)}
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
                      )}
                    />
                  </div>
                ))}
              </div>
              {form.formState.errors.memberships && (
                <p className="mt-1 text-sm text-destructive">
                  {form.formState.errors.memberships.message}
                </p>
              )}
            </div>

            {rootError && <p className="text-sm text-destructive">{rootError}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting
                  ? t('common.saving', { defaultValue: 'Saving…' })
                  : t('common.save', { defaultValue: 'Save' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
