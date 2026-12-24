import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/shared/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/shared/ui/dialog'
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/shared/ui/form'
import { Input } from '@/shared/ui/input'
import { ReauthAlert } from '@/shared/components/ReauthAlert'
import { useRetranslateErrors } from '@/shared/hooks/useRetranslateErrors'
import { isReauthRequired, localizedErrorOr } from '@/shared/api/client'
import { disableTwoFactor } from '@/shared/api/twoFactor'
import { useAuthStore } from '@/shared/stores/auth'
import { useOpenCount } from '@/shared/hooks/useOpenCount'

type TFn = ReturnType<typeof useTranslation>['t']

/** Re-authentication for turning 2FA off: the password when the account has
 *  one (a passwordless account needs a recent login — `reauth_required`),
 *  and a code from the authenticator. */
const buildSchema = (t: TFn, needsPassword: boolean) =>
  z.object({
    current_password: needsPassword ? z.string().min(1, t('auth.validation.required')) : z.string(),
    code: z.string().regex(/^\d{6}$/, t('profile.twoFactor.codeInvalid')),
  })
type FormValues = z.infer<ReturnType<typeof buildSchema>>

interface Props {
  open: boolean
  onClose: () => void
  onDisabled?: () => void
}


/** Remounts on every open so the form and local state start fresh. */
export function Disable2FAModal(props: Props) {
  return <Disable2FAModalContent key={useOpenCount(props.open)} {...props} />
}

function Disable2FAModalContent({ open, onClose, onDisabled }: Props) {
  const { t } = useTranslation()
  const needsPassword = useAuthStore((s) => s.user?.has_password !== false)
  const [reauthRequired, setReauthRequired] = useState(false)
  const schema = useMemo(() => buildSchema(t, needsPassword), [t, needsPassword])
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { current_password: '', code: '' },
  })
  useRetranslateErrors(form)

  const onSubmit = async (values: FormValues) => {
    setReauthRequired(false)
    try {
      await disableTwoFactor({
        current_password: needsPassword ? values.current_password : '',
        code: values.code,
      })
      toast.success(t('profile.twoFactor.disabledToast', { defaultValue: '2FA disabled' }))
      onDisabled?.()
      onClose()
    } catch (err: unknown) {
      if (isReauthRequired(err)) {
        setReauthRequired(true)
        return
      }
      const apiError = err as { current_password?: string; otp_code?: string }
      if (apiError.current_password) {
        form.setError('current_password', { type: 'server', message: apiError.current_password })
      } else if (apiError.otp_code) {
        form.setError('code', { type: 'server', message: apiError.otp_code })
      } else {
        // Coded errors (invalid_otp, staff_2fa_required, tenant_2fa_required,
        // hijacked_session…) come translated; anything else is generic.
        form.setError('root', { type: 'server', message: localizedErrorOr(err, t('common.saveError')) })
      }
    }
  }

  const submitting = form.formState.isSubmitting

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !submitting && onClose()}>
      <DialogContent className="cmp-disable-2fa-modal sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t('profile.twoFactor.disableTitle', { defaultValue: 'Disable two-factor authentication' })}
          </DialogTitle>
          <DialogDescription>
            {t('profile.twoFactor.disableBody', {
              defaultValue: 'Confirm your password and enter a current code to remove 2FA from your account.',
            })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
            {needsPassword && (
              <FormField
                control={form.control}
                name="current_password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('profile.currentPassword', { defaultValue: 'Current password' })}</FormLabel>
                    <FormControl>
                      <Input type="password" autoComplete="current-password" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="code"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('profile.twoFactor.codeLabel', { defaultValue: '6-digit code' })}</FormLabel>
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="123456"
                      {...field}
                      onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {reauthRequired && <ReauthAlert />}
            {form.formState.errors.root && (
              <p role="alert" className="text-sm text-destructive">{form.formState.errors.root.message}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" variant="destructive" disabled={submitting}>
                {submitting
                  ? t('common.saving', { defaultValue: 'Saving…' })
                  : t('profile.twoFactor.disableConfirm', { defaultValue: 'Disable 2FA' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
