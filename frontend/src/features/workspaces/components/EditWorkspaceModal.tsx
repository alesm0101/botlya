import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { AlertTriangle } from 'lucide-react'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/shared/ui/alert-dialog'
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert'
import { Button } from '@/shared/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/shared/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'
import { useUrlModal } from '@/shared/hooks/useUrlModal'
import { canManageWorkspace } from '@/shared/lib/permissions'
import { updateWorkspace } from '@/shared/api/workspaces'
import { useAuthStore } from '@/shared/stores/auth'
import { useWorkspaceStore } from '@/shared/stores/workspace'

const SLUG_REGEX = /^[a-z0-9-]+$/

const schema = z.object({
  name: z.string().trim().min(1).max(255),
  slug: z.string().regex(SLUG_REGEX).max(255),
})
type FormValues = z.infer<typeof schema>

/**
 * URL-driven modal for renaming a workspace + tweaking its slug.
 *
 * Reachable via `?modal=edit-workspace&modal_id=<workspace-uuid>` and mounted
 * once in `DashboardLayout` so any in-app navigation can open it. Permissions
 * are gated client-side by `canManageWorkspace` (mirrors the backend's
 * `IsTenantOwnerOrWorkspaceAdmin`); the backend re-checks on PATCH.
 *
 * Disclosure: the destructive Alert at the top is always visible while the
 * modal is open. The legacy AlertDialog confirm-on-slug-change stays as a
 * second-line safety net that previews the URL diff before persisting.
 */
export function EditWorkspaceModal() {
  const { t } = useTranslation()
  const modal = useUrlModal('edit-workspace')
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces)
  const user = useAuthStore((s) => s.user)
  const canManage = canManageWorkspace(user)

  const targetWorkspace = workspaces.find((w) => w.id === modal.modalId) ?? null

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', slug: '' },
  })

  // Re-seed the form whenever a different workspace is targeted.
  useEffect(() => {
    if (targetWorkspace) {
      form.reset({ name: targetWorkspace.name, slug: targetWorkspace.slug })
      setServerError(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetWorkspace?.id])

  const handleClose = () => {
    setServerError(null)
    setConfirmOpen(false)
    modal.closeModal()
  }

  const persist = async (values: FormValues) => {
    if (!targetWorkspace) return
    setSaving(true)
    setServerError(null)
    try {
      await updateWorkspace(targetWorkspace.id, {
        name: values.name,
        slug: values.slug,
      })
      await fetchWorkspaces()
      toast.success(t('settings.toasts.saved', { defaultValue: 'Settings saved' }))
      setConfirmOpen(false)
      handleClose()
    } catch (err: unknown) {
      const apiError = err as { detail?: string; slug?: string; name?: string }
      const msg = apiError.slug ?? apiError.name ?? apiError.detail
      if (msg) setServerError(msg)
      toast.error(msg ?? t('common.saveError', { defaultValue: 'Could not save' }))
    } finally {
      setSaving(false)
    }
  }

  const onSubmit = (values: FormValues) => {
    if (!targetWorkspace) return
    // Slug change → require explicit confirmation. Same-slug rename
    // persists directly because no public URL changes.
    if (values.slug !== targetWorkspace.slug) {
      setConfirmOpen(true)
      return
    }
    void persist(values)
  }

  const formValues = form.watch()
  const slugChanged = targetWorkspace ? formValues.slug !== targetWorkspace.slug : false

  // Defense-in-depth: even though the only entry point gates this modal
  // server-side, returning null for users without manage rights keeps the
  // form from rendering on a hand-crafted URL.
  if (!canManage) return null

  return (
    <>
      <Dialog open={modal.open && targetWorkspace !== null} onOpenChange={(v) => !v && handleClose()}>
        <DialogContent className="cmp-edit-workspace-modal sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t('settings.general.editTitle', { defaultValue: 'Edit workspace' })}
            </DialogTitle>
            <DialogDescription>
              {t('settings.general.editHint', {
                defaultValue: 'Name is shown across the app. Slug is part of public URLs (/p/<tenant>/<slug>/...).',
              })}
            </DialogDescription>
          </DialogHeader>

          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>
              {t('settings.general.urlWarningTitle', { defaultValue: 'Public URLs may change' })}
            </AlertTitle>
            <AlertDescription>
              {t('settings.general.urlWarning', {
                defaultValue: 'Changing the slug breaks every previously-shared public link to this workspace until it is updated manually.',
              })}
            </AlertDescription>
          </Alert>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('settings.general.name', { defaultValue: 'Name' })}</FormLabel>
                    <FormControl>
                      <Input {...field} maxLength={255} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="slug"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('settings.general.slug', { defaultValue: 'Slug' })}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        maxLength={255}
                        onChange={(e) => field.onChange(e.target.value.toLowerCase())}
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      {t('settings.general.slugHint', {
                        defaultValue: 'Lowercase letters, numbers, hyphens. Used in public URLs — changing it breaks shared links.',
                      })}
                    </p>
                    <FormMessage>
                      {form.formState.errors.slug && t('settings.general.slugInvalid', {
                        defaultValue: 'Only lowercase letters, numbers and hyphens are allowed.',
                      })}
                    </FormMessage>
                  </FormItem>
                )}
              />
              {serverError && (
                <p className="text-sm text-destructive">{serverError}</p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={handleClose} disabled={saving}>
                  {t('common.cancel', { defaultValue: 'Cancel' })}
                </Button>
                <Button type="submit" disabled={saving || !form.formState.isDirty}>
                  {saving
                    ? t('common.saving', { defaultValue: 'Saving…' })
                    : t('settings.save', { defaultValue: 'Save changes' })}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmOpen && slugChanged} onOpenChange={(o) => !o && setConfirmOpen(false)}>
        <AlertDialogContent className="cmp-edit-workspace-modal">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.general.slugConfirmTitle', { defaultValue: 'Confirm URL change' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.general.slugConfirmDescription', {
                defaultValue: 'Changing the slug rewrites the workspace\'s public URLs. Shared links, bookmarks, sitemaps, and integrations using the old URL will stop working.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {targetWorkspace && (
            <p className="font-mono text-xs">
              <span className="text-muted-foreground">/p/.../{targetWorkspace.slug}/...</span>
              {' → '}
              <span className="text-foreground">/p/.../{formValues.slug}/...</span>
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => void persist(form.getValues())} disabled={saving}>
              {saving
                ? t('common.saving', { defaultValue: 'Saving…' })
                : t('settings.general.slugConfirmAction', { defaultValue: 'Change URL and save' })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
