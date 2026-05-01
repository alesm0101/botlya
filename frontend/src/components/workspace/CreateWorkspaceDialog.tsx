import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { useUrlModal } from '@/hooks/useUrlModal'
import { isTenantOwner } from '@/lib/permissions'
import { activateWorkspace, createWorkspace } from '@/lib/workspaces'
import { useAuthStore } from '@/stores/auth'
import { useWorkspaceStore } from '@/stores/workspace'

const schema = z.object({
  name: z.string().trim().min(1).max(255),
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
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const setActiveId = useWorkspaceStore((s) => s.setActiveId)
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const canCreate = isTenantOwner(user)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '' },
  })

  const handleClose = () => {
    form.reset({ name: '' })
    setServerError(null)
    modal.closeModal()
  }

  const onSubmit = async (values: FormValues) => {
    setSaving(true)
    setServerError(null)
    try {
      const created = await createWorkspace({ name: values.name })
      await fetchWorkspaces()
      const activated = await activateWorkspace(created.id)
      setActiveId(created.id)
      setUser(activated.user)
      toast.success(t('workspace.createdToast', {
        name: created.name,
        defaultValue: 'Workspace {{name}} created',
      }))
      handleClose()
      navigate('/')
    } catch (err: unknown) {
      const apiError = err as { detail?: string; name?: string }
      if (apiError.name) {
        form.setError('name', { message: apiError.name })
      }
      const detail = apiError.detail
      if (detail && detail.toLowerCase().includes('limit')) {
        setServerError(detail)
        toast.error(detail)
      } else if (detail) {
        toast.error(detail)
      } else {
        toast.error(t('workspace.createError', {
          defaultValue: 'Could not create the workspace',
        }))
      }
    } finally {
      setSaving(false)
    }
  }

  if (!canCreate) return null

  return (
    <Dialog open={modal.open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="sm:max-w-md">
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
                      autoFocus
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
