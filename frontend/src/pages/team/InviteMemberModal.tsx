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
import { isStepUpCancelled, useStepUp } from '@/hooks/useStepUp'
import { localizedErrorOr } from '@/lib/api'
import { createInvite, type Invite } from '@/lib/team'
import type { Workspace } from '@/lib/workspaces'
import { MembershipRow } from './MembershipRow'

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
  const { requestStepUp, stepUpDialog } = useStepUp()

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
      const payload = {
        email: values.email.trim(),
        is_tenant_owner: values.is_tenant_owner,
        memberships: values.memberships.flatMap((m) =>
          m.selected ? [{ workspace_id: m.workspace_id, role: m.role }] : [],
        ),
      }
      // Owner invites re-authenticate (see useStepUp).
      const invite = values.is_tenant_owner
        ? await requestStepUp((current_password) => createInvite({ ...payload, current_password }))
        : await createInvite(payload)
      toast.success(t('team.invites.createdToast', { email: invite.email, defaultValue: 'Invite sent to {{email}}' }))
      onCreated(invite)
      onClose()
    } catch (err: unknown) {
      if (isStepUpCancelled(err)) return
      const apiError = err as { email?: string; detail?: string; memberships?: string }
      if (apiError.email) form.setError('email', { message: apiError.email })
      else if (apiError.memberships) form.setError('memberships', { message: apiError.memberships })
      else form.setError('root', { message: localizedErrorOr(err, t('common.saveError', { defaultValue: 'Could not save' })) })
    }
  }

  const submitting = form.formState.isSubmitting
  const rootError = form.formState.errors.root?.message

  return (
    <>
    <Dialog open={open} onOpenChange={(v) => !v && !submitting && onClose()}>
      <DialogContent className="cmp-invite-member-modal sm:max-w-md">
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
                    <Input type="email" placeholder="someone@example.com" {...field} />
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
                    <MembershipRow
                      key={row.id}
                      rowKey={row.id}
                      control={form.control}
                      workspaceId={row.workspace_id}
                      workspaceName={row.workspace_name}
                      selectedPath={`memberships.${idx}.selected`}
                      rolePath={`memberships.${idx}.role`}
                      idPrefix="ws"
                    />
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
    {stepUpDialog}
    </>
  )
}
