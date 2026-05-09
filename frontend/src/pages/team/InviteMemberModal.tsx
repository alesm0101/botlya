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
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { createInvite, type Invite } from '@/lib/team'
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

export function InviteMemberModal(props: Props) {
  const { open, onClose, availableWorkspaces, presetWorkspaceId, canPromote, onCreated } = props
  const { t } = useTranslation()

  const schema = useMemo(
    () => z
      .object({
        email: z.string().email(t('auth.validation.emailInvalid', { defaultValue: 'Please enter a valid email address' })),
        is_tenant_owner: z.boolean(),
        memberships: z.array(z.object({
          workspace_id: z.string(),
          workspace_name: z.string(),
          selected: z.boolean(),
          role: z.enum(['admin', 'editor', 'viewer']),
        })),
      })
      .refine(
        (v) => v.is_tenant_owner || v.memberships.some((m) => m.selected),
        { path: ['memberships'], message: t('team.invites.atLeastOneRequired', { defaultValue: 'Pick at least one workspace or invite as tenant owner.' }) },
      ),
    [t],
  )
  type FormValues = z.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: '',
      is_tenant_owner: false,
      memberships: [],
    },
  })
  const { fields } = useFieldArray({ control: form.control, name: 'memberships' })

  // Reset the form whenever the modal opens or the workspaces list changes.
  useEffect(() => {
    if (!open) return
    form.reset({
      email: '',
      is_tenant_owner: false,
      memberships: availableWorkspaces.map((w) => ({
        workspace_id: w.id,
        workspace_name: w.name,
        selected: presetWorkspaceId === w.id,
        role: 'viewer' as const,
      })),
    })
  }, [open, availableWorkspaces, presetWorkspaceId, form])

  const onSubmit = async (values: FormValues) => {
    try {
      const invite = await createInvite({
        email: values.email.trim(),
        is_tenant_owner: values.is_tenant_owner,
        memberships: values.memberships
          .filter((m) => m.selected)
          .map(({ workspace_id, role }) => ({ workspace_id, role })),
      })
      toast.success(t('team.invites.createdToast', { email: invite.email, defaultValue: 'Invite sent to {{email}}' }))
      onCreated(invite)
      onClose()
    } catch (err: unknown) {
      const apiError = err as { email?: string; detail?: string; memberships?: string }
      if (apiError.email) form.setError('email', { message: apiError.email })
      else if (apiError.memberships) form.setError('memberships' as never, { message: apiError.memberships })
      else form.setError('root' as never, { message: apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }) })
    }
  }

  const submitting = form.formState.isSubmitting
  const rootError = (form.formState.errors as Record<string, { message?: string } | undefined>).root?.message

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !submitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('team.invites.modalTitle', { defaultValue: 'Invite member' })}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('team.invites.emailLabel', { defaultValue: 'Email' })}</FormLabel>
                  <FormControl>
                    <Input type="email" autoFocus placeholder="someone@example.com" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {canPromote && (
              <FormField
                control={form.control}
                name="is_tenant_owner"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center gap-2 space-y-0">
                    <FormControl>
                      <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} id="invite-owner" />
                    </FormControl>
                    <Label htmlFor="invite-owner" className="text-sm font-normal">
                      {t('team.invites.ownerLabel', { defaultValue: 'Invite as tenant owner (cross-workspace authority)' })}
                    </Label>
                  </FormItem>
                )}
              />
            )}

            <div>
              <Label>{t('team.invites.workspacesLabel', { defaultValue: 'Workspaces & roles' })}</Label>
              <div className="mt-2 flex max-h-60 flex-col gap-2 overflow-auto rounded-md border border-border p-2">
                {fields.length === 0 ? (
                  <p className="p-2 text-sm text-muted-foreground">
                    {t('team.invites.noWorkspacesAvailable', { defaultValue: 'No workspaces available for invites.' })}
                  </p>
                ) : (
                  fields.map((row, idx) => (
                    <div key={row.id} className="flex items-center justify-between gap-2 rounded p-1">
                      <div className="flex items-center gap-2">
                        <FormField
                          control={form.control}
                          name={`memberships.${idx}.selected`}
                          render={({ field }) => (
                            <Checkbox
                              id={`ws-${row.workspace_id}`}
                              checked={field.value}
                              onCheckedChange={(v) => field.onChange(v === true)}
                            />
                          )}
                        />
                        <Label htmlFor={`ws-${row.workspace_id}`} className="text-sm font-normal">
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
                            disabled={!form.watch(`memberships.${idx}.selected`)}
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
                  ))
                )}
              </div>
              {form.formState.errors.memberships && (
                <p className="mt-1 text-sm text-destructive">
                  {form.formState.errors.memberships.message ?? t('team.invites.atLeastOneRequired', { defaultValue: 'Pick at least one workspace or invite as tenant owner.' })}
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
                  ? t('team.invites.submitting', { defaultValue: 'Sending…' })
                  : t('team.invites.submit', { defaultValue: 'Send invite' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
