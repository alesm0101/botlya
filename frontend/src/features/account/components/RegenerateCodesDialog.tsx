import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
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
import { regenerateRecoveryCodes } from '@/shared/api/twoFactor'
import { useAuthStore } from '@/shared/stores/auth'
import { useOpenCount } from '@/shared/hooks/useOpenCount'

type TFn = ReturnType<typeof useTranslation>['t']

/** Re-authentication for new recovery codes: the password when the account
 *  has one, and always a code from the authenticator app (a recovery code
 *  can't mint new ones). */
const buildSchema = (t: TFn, needsPassword: boolean) =>
  z.object({
    current_password: needsPassword ? z.string().min(1, t('auth.validation.required')) : z.string(),
    code: z.string().regex(/^\d{6}$/, t('profile.twoFactor.codeInvalid')),
  })
type FormValues = z.infer<ReturnType<typeof buildSchema>>

interface Props {
  open: boolean
  onClose: () => void
  onRegenerated: (codes: string[]) => void
}


/** Remounts on every open so the form and local state start fresh. */
export function RegenerateCodesDialog(props: Props) {
  return <RegenerateCodesDialogContent key={useOpenCount(props.open)} {...props} />
}

function RegenerateCodesDialogContent({ open, onClose, onRegenerated }: Props) {
  const { t } = useTranslation()
  const needsPassword = useAuthStore((s) => s.user?.has_password !== false)
  const schema = useMemo(() => buildSchema(t, needsPassword), [t, needsPassword])
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { current_password: '', code: '' },
  })
  useRetranslateErrors(form)
  const [reauthRequired, setReauthRequired] = useState(false)

  const onSubmit = async (values: FormValues) => {
    setReauthRequired(false)
    try {
      const res = await regenerateRecoveryCodes({
        code: values.code,
        ...(needsPassword ? { current_password: values.current_password } : {}),
      })
      onRegenerated(res.recovery_codes)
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
        form.setError('root', { type: 'server', message: localizedErrorOr(err, t('common.saveError')) })
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="cmp-regenerate-codes-dialog sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('profile.twoFactor.regenerateTitle', { defaultValue: 'Regenerate recovery codes?' })}</DialogTitle>
          <DialogDescription>
            {t('profile.twoFactor.regenerateBody', {
              defaultValue: 'Your existing codes will stop working immediately. You will see the 10 new codes once.',
            })}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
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
              <Button type="button" variant="outline" onClick={onClose} disabled={form.formState.isSubmitting}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting
                  ? t('common.saving', { defaultValue: 'Saving…' })
                  : t('profile.twoFactor.regenerateConfirm', { defaultValue: 'Regenerate' })}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
