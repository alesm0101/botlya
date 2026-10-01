import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { AlertTriangle } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useUrlModal } from '@/hooks/useUrlModal'
import { requestEmailChange } from '@/lib/auth'
import { useAuthStore } from '@/stores/auth'

type TFn = ReturnType<typeof useTranslation>['t']

const buildSchema = (t: TFn) =>
  z.object({
    current_password: z.string().min(1, t('auth.validation.required', { defaultValue: 'This field is required' })),
    new_email: z
      .string()
      .email(t('auth.validation.emailInvalid', { defaultValue: 'Please enter a valid email address' }))
      .max(254, t('auth.validation.emailTooLong', { defaultValue: 'Email addresses can be at most 254 characters' })),
  })
type FormValues = z.infer<ReturnType<typeof buildSchema>>

interface Props {
  /** Called when the request succeeded so the parent can refetch the pending banner. */
  onChangeRequested?: () => void
}

export function ChangeEmailModal({ onChangeRequested }: Props) {
  const { t } = useTranslation()
  const modal = useUrlModal('change-email')
  const user = useAuthStore((s) => s.user)
  const [submitting, setSubmitting] = useState(false)

  const schema = useMemo(() => buildSchema(t), [t])
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { current_password: '', new_email: '' },
  })

  useEffect(() => {
    if (modal.open) {
      form.reset({ current_password: '', new_email: '' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal.open])

  const handleClose = () => {
    modal.closeModal()
  }

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true)
    try {
      const res = await requestEmailChange(values)
      toast.success(t('profile.emailChange.successToast', { email: res.pending_email }))
      onChangeRequested?.()
      handleClose()
    } catch (err: unknown) {
      const apiError = err as { current_password?: string; new_email?: string; detail?: string }
      if (apiError.current_password) {
        form.setError('current_password', { message: apiError.current_password })
      }
      if (apiError.new_email) {
        form.setError('new_email', { message: apiError.new_email })
      }
      if (!apiError.current_password && !apiError.new_email) {
        toast.error(apiError.detail ?? t('common.saveError', { defaultValue: 'Could not save' }))
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (!user) return null

  return (
    <Dialog open={modal.open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="cmp-change-email-modal sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('profile.emailChange.modalTitle')}</DialogTitle>
        </DialogHeader>

        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t('profile.emailChange.urlWarningTitle')}</AlertTitle>
          <AlertDescription>{t('profile.emailChange.urlWarning')}</AlertDescription>
        </Alert>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="change-email-current">
                {t('profile.emailChange.currentEmail', { defaultValue: 'Current email' })}
              </Label>
              <Input
                id="change-email-current"
                type="email"
                value={user.email}
                readOnly
                disabled
                aria-readonly="true"
              />
            </div>
            <FormField
              control={form.control}
              name="current_password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('profile.emailChange.currentPassword')}</FormLabel>
                  <FormControl>
                    <Input
                      type="password"
                      autoComplete="current-password"
                      placeholder={t('profile.emailChange.currentPasswordPlaceholder')}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="new_email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('profile.emailChange.newEmail')}</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      autoComplete="email"
                      placeholder={t('profile.emailChange.newEmailPlaceholder')}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose} disabled={submitting}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting
                  ? t('profile.emailChange.submitting')
                  : t('profile.emailChange.submit')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
