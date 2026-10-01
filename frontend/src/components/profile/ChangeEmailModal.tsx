import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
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
import { localizedErrorOr } from '@/lib/api'
import { getTwoFactorStatus } from '@/lib/twoFactor'
import { useAuthStore } from '@/stores/auth'

type TFn = ReturnType<typeof useTranslation>['t']

/** Re-authentication: the password when the account has one, a 2FA code
 *  when 2FA is on (accounts with neither must have logged in recently —
 *  the backend answers `reauth_required` otherwise). */
const buildSchema = (t: TFn, needsPassword: boolean, needsOtp: boolean) =>
  z.object({
    current_password: needsPassword
      ? z.string().min(1, t('auth.validation.required', { defaultValue: 'This field is required' }))
      : z.string(),
    otp_code: needsOtp
      ? z.string().regex(/^(\d{6}|[A-Z0-9]{10})$/, t('profile.emailChange.otpInvalid'))
      : z.string(),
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
  const { t, i18n } = useTranslation()
  const modal = useUrlModal('change-email')
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)
  const [needsOtp, setNeedsOtp] = useState(false)
  const [reauthRequired, setReauthRequired] = useState(false)
  const needsPassword = user?.has_password ?? true

  const schema = useMemo(() => buildSchema(t, needsPassword, needsOtp), [t, needsPassword, needsOtp])
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { current_password: '', otp_code: '', new_email: '' },
  })

  useEffect(() => {
    if (!modal.open) return
    form.reset({ current_password: '', otp_code: '', new_email: '' })
    setReauthRequired(false)
    setNeedsOtp(false)
    let cancelled = false
    getTwoFactorStatus()
      .then((s) => { if (!cancelled) setNeedsOtp(s.enabled) })
      .catch(() => { /* the backend asks for the code if needed (otp_code error) */ })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal.open])

  // Client-side errors already on screen follow a language switch (the
  // resolver is rebuilt with the new `t`; react-hook-form reads the latest
  // one). Only those fields: re-validating everything would flag untouched
  // fields and wipe server errors (set with type "server").
  useEffect(() => {
    const fields = (Object.keys(form.formState.errors) as (keyof FormValues)[])
      .filter((name) => form.formState.errors[name]?.type !== 'server')
    if (fields.length > 0) void form.trigger(fields)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language])

  const handleClose = () => {
    modal.closeModal()
  }

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  const onSubmit = async (values: FormValues) => {
    setSubmitting(true)
    setReauthRequired(false)
    try {
      const res = await requestEmailChange({
        new_email: values.new_email,
        ...(needsPassword ? { current_password: values.current_password } : {}),
        ...(needsOtp ? { otp_code: values.otp_code } : {}),
      })
      toast.success(t('profile.emailChange.successToast', { email: res.pending_email }))
      onChangeRequested?.()
      handleClose()
    } catch (err: unknown) {
      const apiError = err as {
        current_password?: string; otp_code?: string; new_email?: string; detail?: string; code?: string
      }
      if (apiError.code === 'reauth_required') {
        setReauthRequired(true)
        return
      }
      if (apiError.otp_code) setNeedsOtp(true)
      const fields = ['current_password', 'otp_code', 'new_email'] as const
      for (const field of fields) {
        if (apiError[field]) form.setError(field, { type: 'server', message: apiError[field] })
      }
      if (!fields.some((f) => apiError[f])) {
        toast.error(localizedErrorOr(err, t('common.saveError', { defaultValue: 'Could not save' })))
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
            {needsPassword && (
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
            )}
            {needsOtp && (
              <FormField
                control={form.control}
                name="otp_code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('profile.emailChange.otpCode', { defaultValue: '2FA code' })}</FormLabel>
                    <FormControl>
                      <Input
                        autoComplete="one-time-code"
                        maxLength={10}
                        placeholder="123456"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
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

            {reauthRequired && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="flex flex-col items-start gap-2">
                  {t('errors.reauthRequired')}
                  <Button type="button" variant="outline" size="sm" onClick={() => void handleLogout()}>
                    {t('profile.emailChange.logoutToReauth')}
                  </Button>
                </AlertDescription>
              </Alert>
            )}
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
