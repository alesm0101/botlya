import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/shared/ui/alert'
import { Button } from '@/shared/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/shared/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/shared/ui/select'
import { useUrlModal } from '@/shared/hooks/useUrlModal'
import { errorMessageKey, localizedErrorOr } from '@/shared/api/client'
import { isPlatformStaff, isTenantOwner } from '@/shared/lib/permissions'
import { activateWorkspace, createWorkspace, isActivateRequires2FASetup } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { useActiveTenantId, useWorkspaceStore } from '@/shared/stores/workspace'

const schema = z.object({
  name: z.string().trim().min(1).max(255),
  tenant: z.string().optional(),
})
type FormValues = z.infer<typeof schema>

/**
 * Self-contained workspace creation modal. URL-driven via
 * `useUrlModal('create-workspace')` so it can be opened from anywhere
 * (rail `+` button, header switcher) and is bookmarkable / Back-button
 * friendly. Render this component once at the layout level.
 */
export function CreateWorkspaceDialog() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const modal = useUrlModal('create-workspace')
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const setActiveId = useWorkspaceStore((s) => s.setActiveId)
  const setPendingSetup = useWorkspaceStore((s) => s.setPendingSetup)
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const canCreate = isTenantOwner(user)
  // Platform staff who aren't a member of the active tenant have no
  // `request.tenant` on the backend, so they say which tenant the new
  // workspace belongs to — prefilled with the tenant they're looking at.
  // Members create inside their own tenant (request.tenant covers it).
  const activeTenantId = useActiveTenantId()
  const needsTenantPick = isPlatformStaff(user)
    && !(user?.tenants ?? []).some((tenant) => tenant.id === activeTenantId)
  // Derive the available tenants from the workspaces the user can see (for
  // staff that's everything thanks to the get_queryset bypass). Dedup by id.
  const availableTenants = useMemo(() => {
    const map = new Map<string, { id: string; name: string; slug: string }>()
    for (const w of workspaces) {
      if (!map.has(w.tenant)) {
        map.set(w.tenant, {
          id: w.tenant,
          name: w.tenant_name || w.tenant_slug || w.tenant,
          slug: w.tenant_slug || '',
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [workspaces])
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', tenant: '' },
  })

  // Prefill once the active tenant is known (the dialog can open from the
  // URL before workspaces load); never overwrite the user's own pick.
  useEffect(() => {
    if (modal.open && needsTenantPick && activeTenantId && !form.getValues('tenant')) {
      form.setValue('tenant', activeTenantId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal.open, activeTenantId])

  const handleClose = () => {
    form.reset({ name: '', tenant: '' })
    setServerError(null)
    modal.closeModal()
  }

  const onSubmit = async (values: FormValues) => {
    if (needsTenantPick && !values.tenant) {
      form.setError('tenant', {
        message: t('workspace.tenantRequired', {
          defaultValue: 'Pick a tenant to create the workspace in.',
        }),
      })
      return
    }
    setSaving(true)
    setServerError(null)
    try {
      const created = await createWorkspace({
        name: values.name,
        ...(needsTenantPick && values.tenant ? { tenant: values.tenant } : {}),
      })
      // Land in the new workspace (staff can activate any workspace, with
      // or without a membership) BEFORE reloading the list, so the reload
      // doesn't auto-activate another one; select it once it's in the list
      // (otherwise the active tenant can't resolve for a moment). The
      // workspace exists either way: an activation failure is reported as
      // such, never as "could not create" (a retry would duplicate it).
      let activated: Awaited<ReturnType<typeof activateWorkspace>> | null = null
      try {
        activated = await activateWorkspace(created.id)
      } catch {
        activated = null
      }
      if (activated && isActivateRequires2FASetup(activated)) {
        // Same path as every other switch: the Header's Setup2FAModal
        // enrolls, then retries the activation.
        setPendingSetup({ setupToken: activated.setup_token ?? undefined, targetWorkspaceId: created.id, targetName: created.name })
      } else if (activated) {
        // Select it before the reload (which only auto-activates when
        // nothing is selected) and keep the user payload in sync.
        setActiveId(created.id)
        setUser(activated.user)
      }
      await fetchWorkspaces()
      if (activated && !isActivateRequires2FASetup(activated)) void navigate('/')
      if (activated) {
        toast.success(t('workspace.createdToast', { name: created.name, defaultValue: 'Workspace {{name}} created' }))
      } else {
        toast.error(t('workspace.toasts.createdNotActivated', { name: created.name }))
      }
      handleClose()
    } catch (err: unknown) {
      const apiError = err as { name?: string; tenant?: string }
      // Field errors go on their field (one message, not field + toast).
      if (apiError.name) {
        form.setError('name', { message: apiError.name })
        return
      }
      if (apiError.tenant) {
        form.setError('tenant', { message: apiError.tenant })
        return
      }
      if (errorMessageKey(err) === 'workspace.limitReached') {
        setServerError(t('workspace.limitReached'))
        return
      }
      toast.error(localizedErrorOr(err, t('workspace.createError', { defaultValue: 'Could not create the workspace' })))
    } finally {
      setSaving(false)
    }
  }

  if (!canCreate) return null

  return (
    <Dialog open={modal.open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="cmp-create-workspace-dialog sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t('workspace.create', { defaultValue: 'Create workspace' })}
          </DialogTitle>
          <DialogDescription>
            {t('workspace.createHint', {
              defaultValue: 'Pick a clear, short name. You can change it later.',
            })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            {needsTenantPick && (
              <FormField
                control={form.control}
                name="tenant"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('workspace.tenantLabel', { defaultValue: 'Tenant' })}
                    </FormLabel>
                    <FormControl>
                      <Select value={field.value || ''} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue placeholder={t('workspace.tenantPlaceholder', {
                            defaultValue: 'Pick a tenant',
                          })} />
                        </SelectTrigger>
                        <SelectContent>
                          {availableTenants.map((ten) => (
                            <SelectItem key={ten.id} value={ten.id}>
                              {ten.name}
                              {ten.slug && (
                                <span className="ml-1 text-xs text-muted-foreground">
                                  /{ten.slug}
                                </span>
                              )}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('workspace.name', { defaultValue: 'Name' })}
                  </FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      maxLength={255}
                      placeholder={t('workspace.namePlaceholder', {
                        defaultValue: 'e.g. Marketing site',
                      })}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {serverError && (
              <Alert variant="destructive">
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={saving}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? t('common.saving', { defaultValue: 'Saving…' })
                  : t('workspace.create', { defaultValue: 'Create workspace' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
